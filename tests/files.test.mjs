import test from "node:test";
import assert from "node:assert/strict";

import { Files, read, sha, base64 } from "../src/files.mjs";
import { fixtures } from "../src/fixtures.mjs";
import { replay, uuid, now } from "../src/domain.mjs";
import { requestFor, stripPNG } from "../src/privacy.mjs";

const cleanBytes = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGP0jUhmwAaYsIoOWgkA0yIBGEDhgF8AAAAASUVORK5CYII="),
    character => character.charCodeAt(0)
);
const dirtyBytes = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAHHRFWHRwcml2YXRlAG5vdC1yZWFsLXRlc3Qtc2VjcmV0errv7wAAABRJREFUeJxj9I1IZsAGmLCKDloJANMiARhA4YBfAAAAAElFTkSuQmCC"),
    character => character.charCodeAt(0)
);

// This is a unit-test double for OPFS. Browser tests exercise actual OPFS.
class MemoryDirectory {
    constructor() {
        this.files = new Map();
    }

    async getFileHandle(name, options = {}) {
        const files = this.files;
        if (!files.has(name)) {
            if (!options.create) {
                const error = new Error("File not found");
                error.name = "NotFoundError";
                throw error;
            }
            files.set(name, new Blob([]));
        }

        return {
            async getFile() {
                return files.get(name);
            },
            async createWritable() {
                let pending;
                return {
                    async write(data) {
                        pending = data instanceof Blob ? data : new Blob([data]);
                    },
                    async close() {
                        files.set(name, pending);
                    },
                    async abort() {}
                };
            }
        };
    }
}

function memoryStore(workspace = "evaluation") {
    const store = new Files(new MemoryDirectory(), new MemoryDirectory(), workspace);
    let queue = Promise.resolve();
    store.lock = operation => {
        const next = queue.then(operation);
        queue = next.catch(() => {});
        return next;
    };
    return store;
}

function newIssue(media = []) {
    return {
        issue_id: uuid(),
        category: "R01",
        status: "recorded",
        severity: "medium",
        observation: {
            id: uuid(),
            at: now(),
            condition: "present",
            note: "Synthetic unit test",
            location: [72.8246, 19.1431],
            accuracy: null,
            source: "manual",
            fields: {},
            media
        }
    };
}

test("snapshot replay, revision conflict and consistent backup", async () => {
    const store = memoryStore();
    await store.lock(() => store.saveEvents(fixtures()));

    const added = await store.append("create", newIssue(), 63);
    assert.equal(replay(added, "evaluation").records.length, 64);
    await assert.rejects(store.append("create", newIssue(), 63), /changed/);

    const backup = await store.backup();
    const restored = memoryStore();
    await restored.restore(backup, () => {});
    assert.deepEqual(await restored.events(), added);
    assert.equal((await restored.snapshot()).geography, null);
    await assert.rejects(memoryStore("field").restore(backup, () => {}), /workspace/);
});

test("image backup integrity and rejection before changing logical state", async () => {
    const store = memoryStore();
    const image = new Blob([cleanBytes], { type: "image/png" });
    const digest = await store.putImage(image);
    const events = await store.append("create", newIssue([digest]), 0);
    const backup = await store.backup();

    assert.equal(await sha(await store.image(digest)), digest);

    const restored = memoryStore();
    await restored.restore(backup, () => {});
    assert.equal(await sha(await restored.image(digest)), digest);
    assert.deepEqual(await restored.events(), events);

    const invalid = {
        ...backup,
        images: { [digest]: base64(dirtyBytes) }
    };
    await assert.rejects(restored.restore(invalid, () => {}), /integrity/);
    assert.deepEqual(await restored.events(), events);
});

test("strip PNG text metadata before export and require exact approved bytes", async () => {
    const clean = new Blob([cleanBytes], { type: "image/png" });
    const dirty = new Blob([dirtyBytes], { type: "image/png" });
    assert.equal(await sha(await stripPNG(dirty)), await sha(clean));
    await assert.rejects(requestFor("R01", dirty, true, true), /metadata-stripped/);
    const request = await requestFor("R01", clean, true, true);
    assert.equal(request.image_sha256, await sha(clean));
    assert.equal(request.location, undefined);
    await assert.rejects(requestFor("S07", clean, true, true), /Privacy approval/);
});
