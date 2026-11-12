package policy

# Authorization policy for the OntoLearn Annotator.
#
# Input contract (built by inheritance_service/main/libs/access_lib/access_decision_lib.py
# from the annotator's request in ontolearn-annotator/src/lib/abac-client.ts):
#
#   {
#     "subject":      {"id": <userId>, "role": "ADMIN" | "USER" | "MACHINE", "email": <string>},
#     "resource":     {"id": <projectId>, "type": <resource type, see below>},
#     "action":       {"name": "read" | "write" | "delete" | "list" | "invite" | "edit" | "archive" | "restore"},
#     "environments": {<env function name>: [<values>]}
#   }
#
# `subject.role` is the caller's Role in THIS project, read from the annotator's
# ProjectMember table (Prisma enum Role: ADMIN | USER), or MACHINE for a project API key.
# The annotator already denies non-members before calling here, so a request reaching
# this policy always comes from a member of resource.id — this policy decides what that
# member may do, not whether they belong.
#
# Resource types and actions in use (ontolearn-annotator/src/lib/abac-action-categories.ts):
#   settings    read, write
#   data        read, write, delete
#   source      read, write
#   task        read, write
#   playground  read, write
#   project     read, write, delete
#   statistics  read, write
#   user        list, invite, delete, edit
#   sourceType  list
#
# Summary:
#   ADMIN    everything in the project.
#   USER     read and list everything; write on task, playground, data and source
#            (annotate and upload); archive on data. No delete or restore, no
#            settings, no project or member administration.
#   MACHINE  read and write on data, task, playground and source; write on statistics.

# Deny by default: an unknown role, resource type or action is refused.
default allow := false

# A project ADMIN has full control over that project.
allow if {
	input.subject.role == "ADMIN"
}

# A USER may read and list everything in a project they belong to.
allow if {
	input.subject.role == "USER"
	input.action.name in {"read", "list"}
}

# A USER may also do the annotation work itself (complete tasks, use the playground)
# and upload data: writing data and the Sources an upload creates. Deleting data stays
# with ADMIN.
allow if {
	input.subject.role == "USER"
	input.resource.type in {"task", "playground", "data", "source"}
	input.action.name == "write"
}
# A USER may archive an image: it is hidden, not lost, and an ADMIN can restore it.
# Restoring from the archive and permanent deletion stay with ADMIN (the rule above
# grants everything). The annotator also lets an uploader delete their own image
# while no one else has annotated it; that check is done in the app, since OPA does
# not know who uploaded what.
allow if {
	input.subject.role == "USER"
	input.resource.type == "data"
	input.action.name == "archive"
}

# A MACHINE (a project-scoped API key, see ApiKey in schema.prisma) drives the ML
# pipeline scripts (examples/*/playground.py, upload.py, 03_inference/inference.py): it
# may read and write data, tasks, playground tasks and sources within that one project.
# It has no access to settings, project management or user administration; on
# statistics it may only write (next rule).
allow if {
	input.subject.role == "MACHINE"
	input.resource.type in {"data", "task", "playground", "source"}
	input.action.name in {"read", "write"}
}

# A MACHINE may also report training statistics for its project.
allow if {
	input.subject.role == "MACHINE"
	input.resource.type == "statistics"
	input.action.name == "write"
}