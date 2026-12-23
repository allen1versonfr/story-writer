"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/** False until the page's code is running. A form sent before that would only reload the page and lose what was typed. */
export const useAwake = () => useSyncExternalStore(never, () => true, () => false);
