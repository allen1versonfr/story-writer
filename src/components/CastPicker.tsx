import type { Character } from "@/lib/types";

export type Face = Character & { portrait: number | null };

type Props = { characters: Face[]; cast: number[]; onChange: (cast: number[]) => void };

/** Ticking characters by their portrait. Inside a form it also sends characterIds. */
export function CastPicker({ characters, cast, onChange }: Props) {
  return (
    <div className="faces">
      {characters.map((c) => (
        <label key={c.id}>
          {c.portrait !== null && (
            // eslint-disable-next-line @next/next/no-img-element -- already resized by our own route
            <img src={`/api/photos/${c.portrait}?small`} alt="" />
          )}
          <span className="check">
            <input
              type="checkbox"
              name="characterIds"
              value={c.id}
              disabled={c.everywhere === 1}
              checked={c.everywhere === 1 || cast.includes(c.id)}
              onChange={(e) => onChange(e.target.checked ? [...cast, c.id] : cast.filter((id) => id !== c.id))}
            />
            {c.name}
          </span>
          {c.everywhere === 1 && <small>In every story</small>}
        </label>
      ))}
    </div>
  );
}
