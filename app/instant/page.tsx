import { InstantCalculator } from "@/components/instant-calculator";

export const dynamic = "force-dynamic";

export default function InstantPage() {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Instant Funding</h1>
          <p className="sub">
            Kalkulator <strong>Instant Funding Pro</strong>: target lock-in +5%, batas drawdown,
            estimasi payout, dan perbandingan biaya <strong>RAW spread vs commission-free</strong>{" "}
            untuk strategi M15.
          </p>
        </div>
      </div>

      <InstantCalculator />
    </>
  );
}
