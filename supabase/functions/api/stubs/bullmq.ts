// No Redis on Supabase: backend/src/jobs/queue.ts only creates a Queue when REDIS_URL is set,
// and falls back to an immediate notification otherwise.
export class Queue {
  constructor() {
    throw new Error("BullMQ is not available in the Supabase api function");
  }
}
export class Worker extends Queue {}
