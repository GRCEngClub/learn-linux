// Alpine retains the original filenames and manifest so existing disks keep their identity.
export const diskTargets = {
  alpine: { image: ".cache/data.img", template: "public/data.kwsparse.gz", manifest: "disk.json" },
  debian: { image: ".cache/debian-data.img", template: "public/debian-data.kwsparse.gz", manifest: "debian-disk.json" },
} as const;
export type DiskTarget = keyof typeof diskTargets;

export function diskTarget(argument = "alpine"): DiskTarget {
  if (argument === "alpine" || argument === "debian") return argument;
  throw new Error(`Unknown distribution "${argument}". Choose alpine or debian.`);
}
