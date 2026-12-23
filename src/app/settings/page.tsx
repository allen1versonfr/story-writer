import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { BackupSection } from "@/components/BackupSection";
import { ModelSection } from "@/components/ModelSection";
import { PhoneSection } from "@/components/PhoneSection";
import { ReadAloudSection } from "@/components/ReadAloudSection";
import { UpdateSection } from "@/components/UpdateSection";
import { PHONE_HEADER } from "@/lib/phone";
import { publicModel } from "@/lib/settings";
import { getSettings } from "@/lib/store";

export const metadata: Metadata = { title: "Settings" };

export default async function Page() {
  await connection();
  const { writing, vision } = getSettings();
  const onPhone = (await headers()).has(PHONE_HEADER);
  return (
    <div className="narrow">
      <h1>Settings</h1>
      <ModelSection
        role="writing"
        title="Writing model"
        about="Writes the story from your master prompt, characters and instructions."
        settings={publicModel(writing)}
      />
      <ModelSection
        role="vision"
        title="Vision model"
        about="Looks at a character's photos and writes their appearance. It must be able to read pictures."
        settings={publicModel(vision)}
      />
      <ReadAloudSection />
      {!onPhone && <PhoneSection />}
      {!onPhone && <BackupSection />}
      {!onPhone && <UpdateSection />}
    </div>
  );
}
