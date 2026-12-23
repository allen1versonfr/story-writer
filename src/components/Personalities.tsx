import type { Character } from "@/lib/types";

type Props = {
  cast: Pick<Character, "id" | "name" | "alternates">[];
  chosen: Record<number, number>;
  onChange: (chosen: Record<number, number>) => void;
};

/** Which personality each character has in one chat. Shows only those who have more than one. */
export function Personalities({ cast, chosen, onChange }: Props) {
  const some = cast.filter((c) => c.alternates.length > 0);
  if (some.length === 0) return null;
  return (
    <div className="pair">
      {some.map((c) => (
        <label key={c.id}>
          {c.name}&apos;s personality
          <select
            name={`personality-${c.id}`}
            value={chosen[c.id] ?? ""}
            onChange={(e) => onChange({ ...chosen, [c.id]: Number(e.target.value) })}
          >
            <option value="">Usual</option>
            {c.alternates.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}
