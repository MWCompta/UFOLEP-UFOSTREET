/** Lettrage « UFO STREET LEAGUE » (police de titre, aspect usé). */
export function Wordmark({ size = "md" }: { size?: "md" | "xl" }) {
  const big = size === "xl";
  return (
    <span className={`inline-flex flex-col font-heading uppercase leading-[0.85] ${big ? "" : "tracking-wide"}`}>
      <span className={big ? "text-grunge text-7xl sm:text-8xl lg:text-9xl" : "text-2xl"}>UFO Street</span>
      <span
        className={`self-start bg-secondary text-on-secondary ${
          big ? "text-grunge mt-2 -skew-x-6 px-3 pt-1 text-5xl sm:text-6xl lg:text-7xl" : "mt-0.5 px-1 pt-px text-sm tracking-[0.3em]"
        }`}
      >
        League
      </span>
    </span>
  );
}
