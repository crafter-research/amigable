import { describe, expect, test } from "bun:test";
import {
  fetchSsiProjectFicha,
  parseDotNetDate,
  parseSsiDetPayload,
} from "../src/ssi.ts";

describe("Invierte.pe SSI parser and fetcher", () => {
  test("parses /Date(...)/ timestamps and computes sobrecosto + financial-vs-physical gap", () => {
    expect(parseDotNetDate("/Date(1795472239000)/")).toBe("2026-11-23");
    expect(parseDotNetDate(null)).toBeNull();

    const ficha = parseSsiDetPayload("2640680", [
      {
        CODIGO_UNICO: 2640680,
        NOMBRE_INVERSION:
          "MEJORAMIENTO DEL CENTRO DE SALUD\u202e SIETE CUARTONES",
        TIPO_FORMATO: "PROYECTO DE INVERSION",
        MARCO: "INVIERTE",
        SITUACION: "VIABLE",
        ESTADO: "ACTIVO",
        SECTOR: "GOBIERNOS LOCALES",
        ENTIDAD: "MUNICIPALIDAD PROVINCIAL DEL CUSCO",
        FUNCION: "SALUD",
        DES_UNIDAD_UEI: "UEI GERENCIA DE INFRAESTRUCTURA",
        DES_UNIDAD_UF: "UF MUNICIPALIDAD CUSCO",
        MTO_VIABLE: 13697764.81,
        COSTO_ACTUALIZADO: 17675672.88,
        DEV_ACUMULADO: 12446400.4,
        AVAN_FISICO: "38.03",
        BENEFICIARIO: 153329,
        FEC_INI_EJ: "01/04/24",
        FEC_FIN_EJ: "12/07/27",
        FECHA_ULT_ACT_F12B: "/Date(1795472239000)/",
        ET_REGISTRADO: "SI",
        CIERRE_REGISTRADO: "NO",
      },
    ]);

    expect(ficha).not.toBeNull();
    expect(ficha?.nombre).toBe(
      "MEJORAMIENTO DEL CENTRO DE SALUD SIETE CUARTONES",
    ); // BiDi stripped
    expect(ficha?.monto_viable).toBe("13697764.81");
    expect(ficha?.costo_actualizado).toBe("17675672.88");
    expect(ficha?.devengado_acumulado).toBe("12446400.40");
    expect(ficha?.variacion_costo_pct).toBe(29);
    expect(ficha?.avance_financiero_acum_pct).toBe(70.4);
    expect(ficha?.avance_fisico_pct).toBe(38);
    expect(ficha?.brecha_financiero_fisico_pp).toBe(32.4);
    expect(ficha?.tiene_expediente_tecnico).toBe(true);
    expect(ficha?.cierre_registrado).toBe(false);
    expect(ficha?.ssi_url).toBe(
      "https://ofi5.mef.gob.pe/ssi/Ssi/Index?codigo=2640680&tipo=2",
    );
  });

  test("degrades gracefully when Invierte.pe SSI returns HTTP 500 or empty array", async () => {
    const err500 = await fetchSsiProjectFicha("2640680", {
      fetchImpl: async () => new Response("err", { status: 500 }),
    });
    expect(err500.ok).toBe(false);

    const empty = await fetchSsiProjectFicha("2640680", {
      fetchImpl: async () => new Response("[]", { status: 200 }),
    });
    expect(empty.ok).toBe(false);
  });
});
