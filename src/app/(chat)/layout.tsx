import { connection } from "next/server";
import { Sessions } from "@/components/Sessions";
import { listStories } from "@/lib/store";

export default async function Layout({ children }: { children: React.ReactNode }) {
  await connection();
  return (
    <div className="chat">
      <Sessions chats={listStories()} />
      {children}
    </div>
  );
}
