export type Point = { y: number; x: number; o: number; id: number; c: number };
export type Data = {
  date: number;
  munis: {
    name: string;
    lg: number;
    parent: number;
    pref: number;
    flags: number;
  }[];
  towns: { name: string; m: number; s: number }[];
  points: Point[];
};
export function grid(p: Point) {
  const r = Math.floor((p.y - 20000000) / 25000),
    c = Math.floor((p.x - 122000000) / 25000);
  if (r < 0 || r >= 1040 || c < 0 || c >= 1280) throw Error("outside");
  return (
    (Math.floor(r / 16) * 80 + Math.floor(c / 16)) * 256 +
    (r % 16) * 16 +
    (c % 16)
  );
}
export function pool(d: Data) {
  const units: number[] = [],
    map = new Map<string, number>();
  for (const { name } of [...d.munis, ...d.towns])
    if (!map.has(name)) {
      if (name.length === 0 || name.length > 255 || units.length >= 2 ** 24)
        throw Error("span");
      map.set(name, units.length + name.length * 2 ** 24);
      for (let i = 0; i < name.length; i++) units.push(name.charCodeAt(i));
    }
  return { units, map };
}
