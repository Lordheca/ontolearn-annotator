"use client";

import { Button } from "@/app/_components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/app/_components/ui/dropdown-menu";
import { CircleUser } from "lucide-react";
import { signOut, useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";

export default function DropdownUser() {
  const t = useTranslations("Account.Menu");
  const session = useSession()
  const label = session?.data?.user?.name || session?.data?.user?.email;
  // Inside a project, open its About page so the project's header stays complete (F1-22).
  const params = useParams<{ slug?: string }>();
  const aboutHref = params?.slug ? `/projects/${params.slug}/about` : "/about";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" size="icon" className="rounded-full">
          {session?.data?.user?.image ? (
            <Image src={session?.data?.user?.image} alt="" width={40} height={40} className="rounded-full" />
          ) : (
            <CircleUser className="h-5 w-5" />
          )}
          <span className="sr-only">{t('toggleUserMenu')}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {label && (
          <>
            <DropdownMenuLabel className="max-w-64 truncate font-normal">{label}</DropdownMenuLabel>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem asChild>
          <Link href="/account/settings">{t('settings')}</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={aboutHref}>{t('about')}</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => signOut({ callbackUrl: "/" })}>{t('logout')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}