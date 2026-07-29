// db.js — small promise-based IndexedDB wrapper.
// Exposed as a plain global (window.DB) instead of an ES module so this
// app can be opened directly via file:// (browsers block `type="module"`
// scripts from loading other local module files over file://).
//
// Two object stores:
//  - "images": { id (autoIncrement), name, thumb: Blob, display: Blob }
//  - "meta":   { key: "state", ...tournamentState }  (single-row store)

window.DB = (function () {
  const DB_NAME = "image-tournament-db";
  const DB_VERSION = 1;
  const IMAGES_STORE = "images";
  const META_STORE = "meta";

  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IMAGES_STORE)) {
          db.createObjectStore(IMAGES_STORE, { keyPath: "id", autoIncrement: true });
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function tx(storeName, mode) {
    return openDB().then((db) => db.transaction(storeName, mode).objectStore(storeName));
  }

  async function addImage({ name, thumb, display }) {
    const store = await tx(IMAGES_STORE, "readwrite");
    return new Promise((resolve, reject) => {
      const req = store.add({ name, thumb, display });
      req.onsuccess = () => resolve(req.result); // returns new id
      req.onerror = () => reject(req.error);
    });
  }

  async function getAllImageIds() {
    const store = await tx(IMAGES_STORE, "readonly");
    return new Promise((resolve, reject) => {
      const req = store.getAllKeys();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function countImages() {
    const store = await tx(IMAGES_STORE, "readonly");
    return new Promise((resolve, reject) => {
      const req = store.count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function getImage(id) {
    const store = await tx(IMAGES_STORE, "readonly");
    return new Promise((resolve, reject) => {
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteImage(id) {
    const store = await tx(IMAGES_STORE, "readwrite");
    return new Promise((resolve, reject) => {
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function clearImages() {
    const store = await tx(IMAGES_STORE, "readwrite");
    return new Promise((resolve, reject) => {
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function getAllImagesMeta() {
    // returns [{id,name}] without holding all blobs in memory at once.
    const store = await tx(IMAGES_STORE, "readonly");
    return new Promise((resolve, reject) => {
      const results = [];
      const req = store.openCursor();
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          results.push({ id: cursor.value.id, name: cursor.value.name });
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      req.onerror = () => reject(req.error);
    });
  }

  // ---- tournament state (meta store, single row keyed "state") ----

  async function saveState(state) {
    const store = await tx(META_STORE, "readwrite");
    return new Promise((resolve, reject) => {
      const req = store.put(Object.assign({ key: "state" }, state));
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function loadState() {
    const store = await tx(META_STORE, "readonly");
    return new Promise((resolve, reject) => {
      const req = store.get("state");
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function clearState() {
    const store = await tx(META_STORE, "readwrite");
    return new Promise((resolve, reject) => {
      const req = store.delete("state");
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function resetEverything() {
    await clearImages();
    await clearState();
  }

  return {
    addImage, getAllImageIds, countImages, getImage, deleteImage, clearImages,
    getAllImagesMeta, saveState, loadState, clearState, resetEverything,
  };
})();
