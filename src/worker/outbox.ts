import { ResultAsync, okAsync } from "neverthrow";

/** Holds things until the server has accepted them, so a match that ends while it is down is not lost. */
export function createOutbox<T>(send: (items: T[]) => ResultAsync<void, string>) {
  let waiting: T[] = [];
  return {
    add: (item: T) => void waiting.push(item),
    /** Answers how many were accepted, 0 when there was nothing to send. */
    flush: (): ResultAsync<number, string> => {
      const batch = [...waiting];
      if (!batch.length) return okAsync(0);
      return send(batch).map(() => ((waiting = waiting.filter((i) => !batch.includes(i))), batch.length));
    },
  };
}
