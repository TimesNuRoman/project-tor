import type { Document } from './types';

export interface ProjectMeta {
  id: string;
  title: string;
  updatedAt: number;
  rev: number;
}

export interface ProjectStore {
  list(): Promise<ProjectMeta[]>;
  load(id: string): Promise<Document | null>;
  create(title: string): Promise<ProjectMeta>;
  save(id: string, doc: Document): Promise<ProjectMeta>;
  remove(id: string): Promise<void>;
}
