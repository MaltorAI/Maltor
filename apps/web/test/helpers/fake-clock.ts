import type { CancelTimer, ConnectionClock } from "@/connection/types";

interface ScheduledTask {
  id: number;
  runAt: number;
  intervalMs: number | null;
  callback: () => void;
}

export class FakeClock implements ConnectionClock {
  private currentTime = 1_700_000_000_000;
  private nextTaskId = 1;
  private readonly tasks = new Map<number, ScheduledTask>();

  now = (): number => this.currentTime;

  setTimeout = (callback: () => void, delayMs: number): CancelTimer => {
    const id = this.nextTaskId;
    this.nextTaskId += 1;
    this.tasks.set(id, {
      id,
      runAt: this.currentTime + delayMs,
      intervalMs: null,
      callback,
    });
    return () => {
      this.tasks.delete(id);
    };
  };

  setInterval = (callback: () => void, delayMs: number): CancelTimer => {
    const id = this.nextTaskId;
    this.nextTaskId += 1;
    this.tasks.set(id, {
      id,
      runAt: this.currentTime + delayMs,
      intervalMs: delayMs,
      callback,
    });
    return () => {
      this.tasks.delete(id);
    };
  };

  advanceBy(ms: number): void {
    const targetTime = this.currentTime + ms;
    while (true) {
      let nextTask: ScheduledTask | null = null;
      for (const task of this.tasks.values()) {
        if (
          task.runAt <= targetTime &&
          (nextTask === null || task.runAt < nextTask.runAt)
        ) {
          nextTask = task;
        }
      }
      if (nextTask === null) {
        break;
      }
      this.currentTime = nextTask.runAt;
      if (nextTask.intervalMs === null) {
        this.tasks.delete(nextTask.id);
      } else {
        nextTask.runAt = this.currentTime + nextTask.intervalMs;
      }
      nextTask.callback();
    }
    this.currentTime = targetTime;
  }
}
