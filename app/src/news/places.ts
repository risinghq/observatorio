export type District = {
  ubigeo: string;
  nombre: string;
  provincia: string;
  departamento: string;
};

export type Named = {
  department: string | null;
  province: string | null;
  district: string | null;
};

export const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** How the press calls a place, and the name INEI gives it. */
const PRESS_NAMES: Record<string, string> = {
  surco: "santiago de surco",
  "ate vitarte": "ate",
  vitarte: "ate",
  huaycan: "ate",
  chosica: "lurigancho",
  "lurigancho chosica": "lurigancho",
  "lima cercado": "lima",
  "centro de lima": "lima",
  "lima metropolitana": "lima",
  "lima provincias": "lima",
  "26 de octubre": "veintiseis de octubre",
  "gregorio albarracin": "coronel gregorio albarracin lanchipa",
  "gregorio albarracin lanchipa": "coronel gregorio albarracin lanchipa",
  "carmen de la legua": "carmen de la legua reynoso",
  "victor larco": "victor larco herrera",
  tambogrande: "tambo grande",
  vilcashuaman: "vilcas huaman",
};

function official(name: string): string {
  const plain = fold(name)
    .replace(
      /^(distrito|provincia constitucional|provincia|region|departamento) (de |del )?/,
      "",
    )
    .replace(/^cercado de /, "");
  return PRESS_NAMES[plain] ?? plain;
}

/**
 * Finds the ubigeo of a place a story names: six digits for a district, four
 * for a province, two for a department. It keeps the finest level that is
 * certain, because a district name alone can repeat within a department.
 */
export class Places {
  /** Every ubigeo of the three levels, with INEI's unaccented name. */
  readonly names = new Map<string, string>();
  private readonly departments = new Map<string, string>();
  private readonly provinces = new Map<string, string>();
  private readonly districts = new Map<string, Set<string>>();

  constructor(rows: District[]) {
    for (const r of rows) {
      const department = r.ubigeo.slice(0, 2);
      const province = r.ubigeo.slice(0, 4);
      this.names.set(department, r.departamento);
      this.names.set(province, r.provincia);
      this.names.set(r.ubigeo, r.nombre);
      this.departments.set(fold(r.departamento), department);
      this.provinces.set(`${department} ${fold(r.provincia)}`, province);
      for (const within of [department, province]) {
        const key = `${within} ${fold(r.nombre)}`;
        const found = this.districts.get(key) ?? new Set();
        this.districts.set(key, found.add(r.ubigeo));
      }
    }
  }

  find(place: Named): string | null {
    const department =
      place.department && this.departments.get(official(place.department));
    if (!department) return null;
    const province =
      place.province &&
      this.provinces.get(`${department} ${official(place.province)}`);
    if (place.district) {
      const name = official(place.district);
      for (const within of [province, department]) {
        const found = within && this.districts.get(`${within} ${name}`);
        if (found && found.size === 1) return [...found][0]!;
      }
      // The press writes a province where the story asks for a district.
      const asProvince = this.provinces.get(`${department} ${name}`);
      if (!province && asProvince) return asProvince;
    }
    return province || department;
  }

  /** The names as the press writes them, which carry the accents. */
  spelled(places: (Named & { ubigeo: string | null })[]): Map<string, string> {
    const uses = new Map<string, Map<string, number>>();
    for (const p of places) {
      if (!p.ubigeo) continue;
      const parts = [
        [p.ubigeo.slice(0, 2), p.department],
        [p.ubigeo.slice(0, 4), p.province],
        [p.ubigeo, p.district],
      ] as const;
      for (const [ubigeo, name] of parts) {
        if (!name || fold(name) !== fold(this.names.get(ubigeo)!)) continue;
        const seen = uses.get(ubigeo) ?? new Map<string, number>();
        uses.set(ubigeo, seen.set(name, (seen.get(name) ?? 0) + 1));
      }
    }
    const out = new Map(this.names);
    for (const [ubigeo, seen] of uses) {
      out.set(ubigeo, [...seen].sort((a, b) => b[1] - a[1])[0]![0]);
    }
    return out;
  }
}

/** Reads the map's district layer (docs/series.md) as the list of places. */
export async function loadPlaces(file: string): Promise<Places> {
  const layer = (await Bun.file(file).json()) as {
    features: { properties: District }[];
  };
  return new Places(layer.features.map((f) => f.properties));
}
