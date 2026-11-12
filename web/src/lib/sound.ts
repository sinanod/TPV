// Aviso sonoro de pedido nuevo (tres pitidos). El navegador solo deja sonar
// tras una interacción con la página; en el TPV siempre la hay (el login).
let ctx: AudioContext | null = null;

export function newOrderChime() {
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
    [0, 0.25, 0.5].forEach((delay, i) => {
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      osc.frequency.value = i === 2 ? 1175 : 880;
      osc.connect(gain);
      gain.connect(ctx!.destination);
      const t = ctx!.currentTime + delay;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      osc.start(t);
      osc.stop(t + 0.22);
    });
  } catch {
    // Sin audio disponible: queda el aviso en pantalla
  }
}
