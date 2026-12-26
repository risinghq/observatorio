/**
 * When attacks concentrate. The shares are the ones measured in docs/news.md,
 * "Hours of the attacks".
 */
export function WatchTimes() {
  return (
    <section>
      <h2>A qué hora suelen atacar</h2>
      <ul>
        <li>Transporte: de 7 a 11 de la noche, el 42 % de los ataques.</li>
        <li>Negocios: de medianoche a 4 de la madrugada, el 33 %.</li>
        <li>Otras personas: de 8 de la noche a medianoche, el 36 %.</li>
      </ul>
      <p className="muted">
        Las horas salen de las extorsiones, homicidios y ataques armados de 2026
        en todo el país, solo los que tienen hora exacta en las noticias. Si
        fueran igual a toda hora, cada grupo tendría 17 %.
      </p>
    </section>
  );
}
