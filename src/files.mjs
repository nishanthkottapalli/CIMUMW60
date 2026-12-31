import { replay, requireThat, isHash, uuid, now } from "./domain.mjs";

const MiB = 1024 * 1024;
const MAX_IMAGE = 8 * MiB;
const MAX_SNAPSHOT = 64 * MiB;
const MAX_BACKUP = 128 * MiB;

// Blob digests identify immutable binary evidence. A digest verifies bytes,
// not the truth of the event or the photographer's identity.
export async function sha(blob) {
    const bytes = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return Array.from(new Uint8Array(bytes), byte =>
        byte.toString(16).padStart(2, "0")
    ).join("");
}

export function base64(bytes) {
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 16384) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
    }
    return btoa(binary);
}

export function decode64(value) {
    requireThat(
        typeof value === "string" &&
        value.length <= 4 * Math.ceil(MAX_IMAGE / 3) &&
        value.length % 4 === 0 &&
        /^[A-Za-z0-9+/]*={0,2}$/.test(value),
        "Invalid image Base64"
    );
    return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

// OPFS contains ordinary JSON and image files, not database records.
export async function read(directory, name) {
    try {
        const handle = await directory.getFileHandle(name);
        return await handle.getFile();
    } catch (error) {
        if (error.name === "NotFoundError") return null;
        throw error;
    }
}

export async function write(directory, name, data) {
    const handle = await directory.getFileHandle(name, { create: true });
    const writer = await handle.createWritable();
    try {
        await writer.write(data);
        await writer.close();
    } catch (error) {
        try {
            await writer.abort();
        } catch {
            // A writer may already have closed. Preserve the original error.
        }
        throw error;
    }
}

function imageReferences(state) {
    const originals = state.records.flatMap(issue =>
        issue.observations.flatMap(observation => observation.media)
    );
    const derivatives = state.approvals.map(approval => approval.image_sha256);
    return new Set([...originals, ...derivatives]);
}

async function hasImageSignature(blob) {
    const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    const png = [137, 80, 78, 71, 13, 10, 26, 10].every(
        (byte, index) => bytes[index] === byte
    );
    const webp =
        String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
        String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
    return jpeg || png || webp;
}

/**
 * Each workspace has its own directory and lock. All logical state is saved
 * in one replaceable JSON snapshot; evidence is addressed by content hash.
 *
 * A failed write can leave an unreferenced blob, but cannot commit half of a
 * record or replace the geography independently of its restored event stream.
 */
export class Files {
    constructor(root, images, workspace) {
        this.root = root;
        this.images = images;
        this.workspace = workspace;
    }

    static async open(workspace) {
        requireThat(
            ["evaluation", "field"].includes(workspace),
            "Unknown workspace"
        );
        requireThat(
            navigator.storage?.getDirectory && navigator.locks,
            "Secure browser with OPFS and Web Locks required"
        );
        const storage = await navigator.storage.getDirectory();
        const root = await storage.getDirectoryHandle(
            "cimumw60-v04-" + workspace,
            { create: true }
        );
        const images = await root.getDirectoryHandle("images", { create: true });
        return new Files(root, images, workspace);
    }

    lock(operation) {
        return navigator.locks.request(
            "cimumw60-v04-" + this.workspace,
            operation
        );
    }

    async snapshot() {
        const file = await read(this.root, "workspace.json");
        if (file) {
            requireThat(file.size <= MAX_SNAPSHOT, "Workspace file too large");
            const snapshot = JSON.parse(await file.text());
            requireThat(
                snapshot.schema === "cimumw60.workspace.v1" &&
                snapshot.workspace === this.workspace,
                "Wrong workspace"
            );
            replay(snapshot.events, this.workspace);
            return snapshot;
        }

        // Compatibility with the earlier v0.4.0 candidate file layout.
        const oldEvents = await read(this.root, "events.json");
        const oldGeography = await read(this.root, "geography.json");
        let events = [];

        if (oldEvents) {
            requireThat(oldEvents.size <= 32 * MiB, "Legacy events too large");
            const legacy = JSON.parse(await oldEvents.text());
            requireThat(
                legacy.schema === "cimumw60.events.v1" &&
                legacy.workspace === this.workspace,
                "Wrong legacy workspace"
            );
            events = legacy.events;
            replay(events, this.workspace);
        }

        return {
            schema: "cimumw60.workspace.v1",
            workspace: this.workspace,
            events,
            geography: oldGeography ? JSON.parse(await oldGeography.text()) : null
        };
    }

    async events() {
        return (await this.snapshot()).events;
    }

    async geography() {
        return (await this.snapshot()).geography ?? null;
    }

    async checkBudget(snapshot, pendingFiles = new Map()) {
        const state = replay(snapshot.events, this.workspace);
        const json = JSON.stringify(snapshot);
        let estimatedBytes = new Blob([json]).size + 2048;
        requireThat(estimatedBytes <= MAX_SNAPSHOT, "Workspace metadata limit");

        // JSON backups embed evidence as Base64: four bytes per three bytes.
        for (const hash of imageReferences(state)) {
            const file = pendingFiles.get(hash) ?? await read(this.images, hash);
            requireThat(file && file.size <= MAX_IMAGE, "Missing or invalid image");
            estimatedBytes += 4 * Math.ceil(file.size / 3) + 80;
        }

        requireThat(
            estimatedBytes <= MAX_BACKUP - 4096,
            "Portable backup budget reached"
        );
        return json;
    }

    async commit(snapshot, pendingFiles) {
        const json = await this.checkBudget(snapshot, pendingFiles);
        await write(this.root, "workspace.json", json);
    }

    async append(type, payload, expectedCount) {
        return this.lock(async () => {
            const current = await this.snapshot();
            requireThat(
                expectedCount === current.events.length,
                "Workspace changed in another tab; reopen workspace"
            );
            const event = {
                id: uuid(),
                seq: current.events.length + 1,
                workspace: this.workspace,
                type,
                at: now(),
                payload
            };
            const events = [...current.events, event];
            await this.commit({ ...current, events });
            return events;
        });
    }

    // Caller holds the workspace lock during initial fixture generation.
    async saveEvents(events) {
        const current = await this.snapshot();
        await this.commit({ ...current, events });
    }

    async putImage(blob) {
        requireThat(
            blob.size > 0 &&
            blob.size <= MAX_IMAGE &&
            ["image/png", "image/jpeg", "image/webp"].includes(blob.type) &&
            await hasImageSignature(blob),
            "Only valid PNG/JPEG/WebP up to 8 MiB"
        );
        const hash = await sha(blob);
        await this.lock(async () => {
            const existing = await read(this.images, hash);
            if (existing) {
                requireThat(await sha(existing) === hash, "Existing image corrupted");
            } else {
                await write(this.images, hash, blob);
            }
        });
        return hash;
    }

    async image(hash) {
        requireThat(isHash(hash), "Invalid image digest");
        const file = await read(this.images, hash);
        requireThat(file && await sha(file) === hash, "Image missing or corrupted");
        return file;
    }

    async putGeography(geography) {
        requireThat(this.workspace === "field", "Real geography belongs in field workspace");
        await this.lock(async () => {
            const current = await this.snapshot();
            await this.commit({ ...current, geography });
        });
    }

    async backup() {
        return this.lock(async () => {
            const current = await this.snapshot();
            await this.checkBudget(current);
            const images = {};

            for (const hash of imageReferences(replay(current.events, this.workspace))) {
                const file = await this.image(hash);
                images[hash] = base64(new Uint8Array(await file.arrayBuffer()));
            }

            const backup = {
                schema: "cimumw60.backup.v1",
                workspace: this.workspace,
                events: current.events,
                images,
                geography: current.geography
            };
            requireThat(
                new Blob([JSON.stringify(backup)]).size <= MAX_BACKUP,
                "Backup exceeds 128 MiB"
            );
            return backup;
        });
    }

    async restore(backup, validateGeography) {
        requireThat(
            backup?.schema === "cimumw60.backup.v1" &&
            backup.workspace === this.workspace,
            "Wrong backup or workspace"
        );
        const state = replay(backup.events, this.workspace);
        const hashes = imageReferences(state);
        requireThat(
            backup.images && typeof backup.images === "object" &&
            !Array.isArray(backup.images) &&
            Object.keys(backup.images).length === hashes.size,
            "Invalid backup images"
        );

        const files = new Map();
        let bytes = 0;
        for (const hash of hashes) {
            const blob = new Blob([decode64(backup.images[hash])]);
            bytes += blob.size;
            requireThat(
                bytes <= MAX_BACKUP && blob.size <= MAX_IMAGE &&
                await hasImageSignature(blob) && await sha(blob) === hash,
                "Backup image integrity failure"
            );
            files.set(hash, blob);
        }

        if (backup.geography) {
            requireThat(this.workspace === "field", "Geography cannot cross workspaces");
            validateGeography(backup.geography);
        }

        const snapshot = {
            schema: "cimumw60.workspace.v1",
            workspace: this.workspace,
            events: backup.events,
            geography: backup.geography ?? null
        };

        // Validate the entire snapshot before making it visible.
        await this.lock(async () => {
            await this.checkBudget(snapshot, files);
            for (const [hash, blob] of files) {
                await write(this.images, hash, blob);
            }
            await this.commit(snapshot);
        });
    }
}
