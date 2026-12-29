/**
 * Замена better-sqlite3 для десктоп-сборки: встроенный в Node модуль node:sqlite.
 * Нужен, чтобы sidecar не тащил платформенный нативный бинарник (Windows/macOS/Linux).
 * Запуск: node --experimental-sqlite entry.mjs
 */
const { DatabaseSync } = require('node:sqlite');

class Database {
  constructor(path) {
    this.db = new DatabaseSync(path);
  }
  pragma(sql) {
    this.db.exec('PRAGMA ' + sql);
  }
  exec(sql) {
    this.db.exec(sql);
  }
  prepare(sql) {
    const st = this.db.prepare(sql);
    return {
      get: (...args) => st.get(...args),
      all: (...args) => st.all(...args),
      run: (...args) => st.run(...args)
    };
  }
  close() {
    this.db.close();
  }
}

module.exports = Database;
module.exports.default = Database;
