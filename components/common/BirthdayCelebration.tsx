import React, { useEffect, useMemo } from "react";
import { ConfettiCanvas } from "./MetaCelebration";

// Card de aniversário das usuárias do sistema: no dia do aniversário, ao
// entrar no Dashboard, abre a arte dela com confetes caindo e balões subindo.
// A data vale todo ano (só dia/mês). Arte em public/aniversarios/<nome>.jpg.
//
// Para incluir alguém: colocar a arte em public/aniversarios/ e uma linha
// aqui (primeiro nome sem acento, minúsculo).
export const BIRTHDAYS: Record<string, { day: number; month: number; image: string }> = {
  itauane: { day: 31, month: 1, image: "/aniversarios/itauane.jpg" },
  joyce: { day: 25, month: 4, image: "/aniversarios/joyce.jpg" },
  leticia: { day: 9, month: 7, image: "/aniversarios/leticia.jpg" },
  rhaynara: { day: 28, month: 8, image: "/aniversarios/rhaynara.jpg" },
};
// Grafias alternativas do primeiro nome no cadastro.
const ALIASES: Record<string, string> = { raynara: "rhaynara", itauana: "itauane" };

const normalize = (s: string) =>
  String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

export const birthdayKeyOf = (name: string) => {
  const first = normalize(name).split(/\s+/)[0] || "";
  return BIRTHDAYS[first] ? first : ALIASES[first] && BIRTHDAYS[ALIASES[first]] ? ALIASES[first] : "";
};

export const isBirthdayToday = (name: string, today = new Date()) => {
  const b = BIRTHDAYS[birthdayKeyOf(name)];
  return !!b && b.day === today.getDate() && b.month === today.getMonth() + 1;
};

// Só dourados e azuis (tons alternados pra dar profundidade).
const BALLOON_COLORS = ["#d4a537", "#1e3a8a", "#f5c542", "#2563eb", "#b8860b", "#1d4ed8"];

// Balões subindo do pé da tela, cada um com cor, tamanho, velocidade e
// balanço próprios; repetem enquanto o card está aberto.
const RisingBalloons: React.FC = () => {
  const balloons = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => ({
        left: Math.random() * 96,
        size: 46 + Math.random() * 38,
        duration: 7 + Math.random() * 6,
        delay: -Math.random() * 10 + (i < 6 ? 0 : 0.5),
        sway: 12 + Math.random() * 26,
        color: BALLOON_COLORS[i % BALLOON_COLORS.length],
      })),
    []
  );
  return (
    <div className="pointer-events-none fixed inset-0 z-[61] overflow-hidden">
      {balloons.map((b, i) => (
        <div
          key={i}
          className="absolute bottom-0"
          style={{
            left: `${b.left}%`,
            animation: `bdayRise ${b.duration}s linear ${b.delay}s infinite`,
          }}
        >
          <div style={{ animation: `bdaySway ${3 + (i % 3)}s ease-in-out infinite alternate`, ["--sway" as any]: `${b.sway}px` }}>
            <svg width={b.size} height={b.size * 1.9} viewBox="0 0 50 95">
              <defs>
                <radialGradient id={`bg${i}`} cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.75" />
                  <stop offset="35%" stopColor={b.color} />
                  <stop offset="100%" stopColor={b.color} stopOpacity="0.85" />
                </radialGradient>
              </defs>
              <ellipse cx="25" cy="27" rx="22" ry="26" fill={`url(#bg${i})`} />
              <path d="M22 52 L28 52 L25 57 Z" fill={b.color} />
              <path d="M25 57 Q20 68 26 78 Q31 87 24 95" stroke="#ffffffaa" strokeWidth="1" fill="none" />
            </svg>
          </div>
        </div>
      ))}
    </div>
  );
};

type Props = { name: string; onClose: () => void };

const BirthdayCelebration: React.FC<Props> = ({ name, onClose }) => {
  const b = BIRTHDAYS[birthdayKeyOf(name)];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!b) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 animate-[bdayFadeIn_.3s_ease-out]"
        onClick={onClose}
      >
        <div
          className="relative flex max-h-full flex-col items-center animate-[bdayPop_.6s_cubic-bezier(.2,1.4,.4,1)]"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={onClose}
            aria-label="Fechar"
            className="absolute -right-3 -top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white text-xl font-bold text-gray-700 shadow-lg hover:bg-gray-100"
          >
            ×
          </button>
          <img src={b.image} alt={`Feliz aniversário, ${name}!`} className="max-h-[88vh] w-auto max-w-[92vw] rounded-2xl shadow-2xl" />
        </div>
      </div>
      <RisingBalloons />
      <ConfettiCanvas />
      <style>{`
        @keyframes bdayFadeIn { from { opacity: 0 } to { opacity: 1 } }
        @keyframes bdayPop { from { opacity: 0; transform: scale(.6) } to { opacity: 1; transform: scale(1) } }
        @keyframes bdayRise { from { transform: translateY(110%) } to { transform: translateY(-115vh) } }
        @keyframes bdaySway { from { transform: translateX(calc(var(--sway) * -1)) rotate(-4deg) } to { transform: translateX(var(--sway)) rotate(4deg) } }
      `}</style>
    </>
  );
};

export default BirthdayCelebration;
