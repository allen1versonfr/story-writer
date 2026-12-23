"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { plainTitle } from "@/lib/chat-title";
import type { StorySummary } from "@/lib/types";
import { useReplies } from "./liveReplies";
import { SearchBox } from "./SearchBox";

export function Sessions({ chats }: { chats: StorySummary[] }) {
  const path = usePathname();
  const replies = useReplies();
  // Only matters on narrow screens, where the list is folded away. Remembering the page folds it again after a choice.
  const [openOn, setOpenOn] = useState<string | null>(null);
  // The front page starts with the list open: that is where "Chats" leads from inside a chat.
  const open = openOn === path || (openOn === null && path === "/");

  return (
    <aside className={open ? "sessions open" : "sessions"} aria-label="Chats">
      <div className="row">
        <Link href="/" className="button" aria-current={path === "/" ? "page" : undefined}>
          New chat
        </Link>
        <button type="button" className="fold" aria-expanded={open} onClick={() => setOpenOn(open ? "" : path)}>
          {open ? "Hide chats" : `Chats (${chats.length})`}
        </button>
      </div>
      <SearchBox>
        <ul>
          {chats.map((chat) => (
            <li key={chat.id}>
              <Link href={`/stories/${chat.id}`} aria-current={path === `/stories/${chat.id}` ? "page" : undefined}>
                <span>{plainTitle(chat.title)}</span>
                <small>
                  {replies.get(chat.id)?.status === "writing" ? "Writing now" : (chat.characterNames ?? "No characters")}
                </small>
              </Link>
            </li>
          ))}
        </ul>
      </SearchBox>
    </aside>
  );
}
