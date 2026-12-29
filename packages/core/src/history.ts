import type { Document } from './types';
import { cloneDoc } from './ops';

export interface HistoryEntry {
  doc: Document;
  label: string;
}

export class History {
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  private limit: number;
  /** Начало текущей транзакции: откат вернёт документ к этому состоянию. */
  private tx: { doc: Document; label: string } | null = null;

  constructor(limit = 100) {
    this.limit = limit;
  }

  /**
   * Начинает транзакцию: все правки до endTransaction откатятся одним шагом.
   * Нужно агентам — иначе ход из двадцати правок откатывается двадцать раз.
   */
  beginTransaction(doc: Document, label = 'агент'): void {
    if (this.tx) return;
    this.tx = { doc: cloneDoc(doc), label };
  }

  /** Закрывает транзакцию: в историю попадает одно состояние — до начала хода. */
  endTransaction(current: Document, label?: string): void {
    const tx = this.tx;
    this.tx = null;
    if (!tx) return;
    this.past.push({ doc: tx.doc, label: label ?? tx.label });
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    void current;
  }

  /** Отменяет транзакцию, не записывая её в историю. */
  cancelTransaction(): void {
    this.tx = null;
  }

  get inTransaction(): boolean {
    return !!this.tx;
  }

  push(doc: Document, label = 'edit'): void {
    this.past.push({ doc: cloneDoc(doc), label });
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }

  undo(current: Document): Document | null {
    const entry = this.past.pop();
    if (!entry) return null;
    this.future.push({ doc: cloneDoc(current), label: entry.label });
    return cloneDoc(entry.doc);
  }

  redo(current: Document): Document | null {
    const entry = this.future.pop();
    if (!entry) return null;
    this.past.push({ doc: cloneDoc(current), label: entry.label });
    return cloneDoc(entry.doc);
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  clear(): void {
    this.past = [];
    this.future = [];
  }
}
