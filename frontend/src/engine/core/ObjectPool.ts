export class EventBus<EventMap extends Record<string, unknown>> {
  private readonly listeners = new Map<keyof EventMap, Set<(payload: never) => void>>();

  public on<K extends keyof EventMap>(event: K, handler: (payload: EventMap[K]) => void): () => void {
    let bucket = this.listeners.get(event);
    if (!bucket) {
      bucket = new Set();
      this.listeners.set(event, bucket);
    }
    bucket.add(handler as (payload: never) => void);
    return () => {
      bucket?.delete(handler as (payload: never) => void);
    };
  }

  public emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
    const bucket = this.listeners.get(event);
    if (!bucket) return;
    for (const fn of bucket) {
      (fn as (p: EventMap[K]) => void)(payload);
    }
  }

  public clear(): void {
    this.listeners.clear();
  }
}

export class ObjectPool<T> {
  private readonly freeList: T[] = [];
  private readonly activeSet = new Set<T>();
  private readonly factory: () => T;
  private readonly resetFn: (item: T) => void;

  public constructor(initialSize: number, factory: () => T, resetFn: (item: T) => void) {
    this.factory = factory;
    this.resetFn = resetFn;
    for (let i = 0; i < initialSize; i++) {
      this.freeList.push(this.factory());
    }
  }

  public acquire(): T {
    const item = this.freeList.pop() ?? this.factory();
    this.activeSet.add(item);
    return item;
  }

  public release(item: T): void {
    if (!this.activeSet.delete(item)) return;
    this.resetFn(item);
    this.freeList.push(item);
  }

  public releaseAll(): void {
    for (const item of this.activeSet) {
      this.resetFn(item);
      this.freeList.push(item);
    }
    this.activeSet.clear();
  }

  public get activeItems(): ReadonlySet<T> {
    return this.activeSet;
  }
}
