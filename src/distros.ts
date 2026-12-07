export type Distro = "alpine" | "debian";

// Fetch Alpine in a single HTTP range chunk so follow-up reads cannot hit GitHub Pages ETag skew
// (until unkernel supports strict: false on read-only HttpDiskSpec; see pithings/unkernel#239).
export const ALPINE_SINGLE_CHUNK_BYTES = 8 * 1024 * 1024;
