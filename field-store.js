// Separate record from V1's "main". Opening V2 never rewrites V1 history.
const DATABASE = 'atm-shield-demo-v1';
const KEY = 'v2-field';
let database;

async function open() {
  if (database) return database;
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('workspace')) request.result.createObjectStore('workspace');
    };
    request.onsuccess = () => {
      database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error('Đóng tab thử nghiệm cũ rồi mở lại.'));
  });
}

export async function readFieldState() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = db.transaction('workspace', 'readonly').objectStore('workspace').get(KEY);
    request.onsuccess = () => resolve(request.result || { workspace: null, revision: 0 });
    request.onerror = () => reject(request.error);
  });
}

export async function writeFieldState(workspace, expectedRevision) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('workspace', 'readwrite');
    const store = transaction.objectStore('workspace');
    const request = store.get(KEY);
    let revision, conflict;
    request.onsuccess = () => {
      const previous = request.result?.revision || 0;
      if (previous !== expectedRevision) {
        conflict = Error('Dữ liệu đã thay đổi ở tab khác. Tải lại trang trước khi tiếp tục.');
        transaction.abort();
        return;
      }
      revision = previous + 1;
      store.put({ workspace, revision }, KEY);
    };
    transaction.oncomplete = () => resolve(revision);
    transaction.onabort = () => reject(conflict || transaction.error || Error('Chưa lưu được dữ liệu cục bộ.'));
    transaction.onerror = () => reject(transaction.error);
  });
}
