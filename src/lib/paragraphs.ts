export const paragraphs = (text: string) => text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
