/**
 * Übergang nach erfolgreicher Anmeldung: Die Tavernentür geht auf, das Bild zoomt hinein, warmes Licht füllt den Bildschirm.
 * Liefert eine Funktion, die das Licht über der nächsten Seite ausblendet. Ohne Szene (ausgeblendet, noch nicht geladen)
 * oder bei reduzierten Animationen passiert nichts.
 */
export async function enterTavern(): Promise<() => void> {
    const page = document.querySelector<HTMLElement>('.auth-page');
    const stage = page?.querySelector<HTMLElement>('.camp-stage');
    const view = stage?.closest<HTMLElement>('.camp-view');
    const door = stage?.querySelector<SVGGraphicsElement>('[data-part="door"]');
    const leaf = stage?.querySelector<SVGGraphicsElement>('.camp-door');
    if (!page || !stage || !view || !door || !leaf || !view.clientHeight || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};

    (document.activeElement as HTMLElement | null)?.blur(); // Handy: Tastatur schließen
    window.scrollTo({ top: 0, behavior: 'instant' });
    page.dataset.entering = 'true';

    const doorBox = door.getBoundingClientRect();
    const viewBox = view.getBoundingClientRect();
    const stageBox = stage.getBoundingClientRect();
    const x = doorBox.left + doorBox.width / 2;
    const y = doorBox.top + doorBox.height / 2;
    // Am Ende steht die Tür in der Mitte der Szene und füllt sie etwa zur Hälfte, den Rest übernimmt das Licht
    const scale = Math.min(14, viewBox.height / doorBox.height * 1.1);
    const dx = viewBox.left + viewBox.width / 2 - x;
    const dy = viewBox.top + viewBox.height / 2 - y;

    const light = document.createElement('div');
    light.className = 'tavern-light';
    light.dataset.testid = 'tavern-light';
    document.body.append(light);
    const at = `at ${x + dx}px ${y + dy}px`;

    leaf.animate([{ transform: 'none' }, { transform: 'scaleX(.12)' }], { duration: 450, easing: 'ease-in-out', fill: 'forwards' });
    stage.style.transformOrigin = `${x - stageBox.left}px ${y - stageBox.top}px`;
    stage.animate([{ scale: 1 }, { scale }], { duration: 1300, delay: 250, easing: 'cubic-bezier(.6, 0, .7, .6)', fill: 'forwards' });
    // Die Tür ist in der Mitte, bevor das Licht (ab 1050 ms) von dort aus wächst
    stage.animate([{ translate: '0px 0px' }, { translate: `${dx}px ${dy}px` }], { duration: 800, delay: 250, easing: 'ease-in-out', fill: 'forwards' });
    // Bewusst gedämpft: füllt den ganzen Bildschirm und soll niemanden blenden
    const glow = light.animate(
        [
            { clipPath: `circle(0px ${at})`, backgroundColor: '#a8622c' },
            { clipPath: `circle(150vmax ${at})`, backgroundColor: '#6e3d1f', offset: .6 },
            { clipPath: `circle(150vmax ${at})`, backgroundColor: 'hsl(28 20% 12%)' },
        ],
        { duration: 900, delay: 1050, easing: 'ease-in', fill: 'both' },
    );

    const finish = () => {
        light.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, fill: 'forwards' }).finished.finally(() => light.remove());
    };
    // Hintergrund-Tabs halten Animationen an: die Anmeldung darf nie daran hängen bleiben
    await Promise.race([glow.finished, new Promise(resolve => setTimeout(resolve, 2500))]).catch(() => {});
    setTimeout(() => light.isConnected && finish(), 5000);
    return finish;
}
