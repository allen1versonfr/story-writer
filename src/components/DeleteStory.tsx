"use client";

import { useRouter } from "next/navigation";
import { deleteStory } from "@/app/actions";
import { DeleteButton } from "./DeleteButton";

export function DeleteStory({ id }: { id: number }) {
  const router = useRouter();
  return (
    <DeleteButton
      label="Delete chat"
      warning="Every message in this chat will be gone. Its characters and master prompt stay."
      action={() => deleteStory(id)}
      onDone={() => router.push("/")}
    />
  );
}
