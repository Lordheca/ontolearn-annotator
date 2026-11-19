#!/usr/bin/env python3
"""Sample the memory of every running container (and WSL) until Ctrl+C.

Usage: python3 scripts/bench_memory.py <label> [interval_seconds]
Writes bench/memory-<label>.csv and prints peaks per container on exit.
"""
import csv, os, re, subprocess, sys, time
from datetime import datetime

UNITS = {"B": 1 / 2**20, "KiB": 1 / 1024, "MiB": 1, "GiB": 1024, "kB": 1 / 1024, "MB": 1, "GB": 1024}

def to_mib(text):
    m = re.match(r"([\d.]+)\s*([A-Za-z]+)", text.strip())
    return float(m.group(1)) * UNITS.get(m.group(2), 1) if m else 0.0

def wsl_used_mib():
    info = {}
    with open("/proc/meminfo") as f:
        for line in f:
            k, v = line.split(":")
            info[k] = int(v.split()[0]) / 1024
    return info["MemTotal"] - info["MemAvailable"], info["MemTotal"]

def sample():
    out = subprocess.run(
        ["docker", "stats", "--no-stream", "--format", "{{.Name}};{{.MemUsage}};{{.CPUPerc}}"],
        capture_output=True, text=True, check=True).stdout
    rows = []
    for line in out.strip().splitlines():
        name, mem, cpu = line.split(";")
        rows.append((name, to_mib(mem.split("/")[0]), float(cpu.rstrip("%") or 0)))
    return rows

def main():
    label = sys.argv[1]
    every = float(sys.argv[2]) if len(sys.argv) > 2 else 5
    os.makedirs("bench", exist_ok=True)
    path = f"bench/memory-{label}.csv"
    peaks, peak_total, peak_wsl = {}, 0.0, 0.0
    print(f"Sampling every {every}s into {path}. Ctrl+C to stop.")
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["time", "label", "container", "mem_mib", "cpu_pct", "containers_total_mib", "wsl_used_mib"])
        try:
            while True:
                now = datetime.now().isoformat(timespec="seconds")
                rows = sample()
                total = sum(r[1] for r in rows)
                wsl, wsl_total = wsl_used_mib()
                for name, mem, cpu in rows:
                    w.writerow([now, label, name, round(mem, 1), cpu, round(total, 1), round(wsl, 1)])
                    peaks[name] = max(peaks.get(name, 0), mem)
                f.flush()
                peak_total, peak_wsl = max(peak_total, total), max(peak_wsl, wsl)
                time.sleep(every)
        except KeyboardInterrupt:
            pass
    print(f"\nPeaks for '{label}' (MiB):")
    for name, mem in sorted(peaks.items(), key=lambda x: -x[1]):
        print(f"  {name:<40} {mem:8.0f}")
    print(f"  {'ALL CONTAINERS':<40} {peak_total:8.0f}")
    print(f"  {'WSL USED (of ' + str(round(wsl_total)) + ')':<40} {peak_wsl:8.0f}")

if __name__ == "__main__":
    main()