// The `apply` the space settings sections take (`space-settings/StatusList`'s `Apply`), for their stories:
// runs the change, hands its answer to `then` and reports success, as SpaceSettings does, without the
// banner or the busy flag. A failure is reported to `onError` when one is given.
import type { Apply } from "../components/space-settings/StatusList";

export function storyApply(onError: (e: unknown) => void = () => {}): Apply {
  return async (fn, then) => {
    try {
      const result = await fn();
      then?.(result);
      return true;
    } catch (e) {
      onError(e);
      return false;
    }
  };
}
