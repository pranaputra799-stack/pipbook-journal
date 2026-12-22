import { parseMt5History } from "../lib/mt5";

const html = `
<table>
<tr><td>Trade History Report</td></tr>
<tr><td>Ticket</td><td>Open Time</td><td>Type</td><td>Size</td><td>Item</td><td>Price</td><td>S / L</td><td>T / P</td><td>Time</td><td>Price</td><td>Commission</td><td>Swap</td><td>Profit</td></tr>
<tr><td>101</td><td>2024.05.13 09:15:22</td><td>buy</td><td>0.20</td><td>XAUUSD</td><td>2350.10</td><td>2340.00</td><td>2370.00</td><td>2024.05.13 11:40:05</td><td>2362.50</td><td>-4.00</td><td>0.00</td><td>84.20</td></tr>
<tr><td>102</td><td>2024.05.14 14:02:11</td><td>sell</td><td>0.50</td><td>EURUSD</td><td>1.08400</td><td>1.09000</td><td>1.07000</td><td>2024.05.14 16:20:00</td><td>1.08850</td><td>-7.00</td><td>-1.50</td><td>-22.50</td></tr>
<tr><td>103</td><td>2024.05.15 10:00:00</td><td>balance</td><td></td><td></td><td></td><td></td><td></td><td>2024.05.15 10:00:00</td><td></td><td></td><td></td><td>500.00</td></tr>
</table>`;

const csv = `Ticket;Open Time;Type;Size;Item;Price;S/L;T/P;Close Time;Close Price;Commission;Swap;Profit
201;2024.06.03 08:10:00;buy;1.00;GBPUSD;1.27000;1.26000;1.29000;2024.06.03 12:00:00;1.28100;-3,5;0,00;110,00
202;2024.06.04 09:00:00;sell;0.10;USDJPY;156.200;157.000;154.000;2024.06.04 15:30:00;157.100;-1.00;0.00;-9.00
`;

for (const [name, input] of [["HTML", html], ["CSV", csv]] as const) {
  const r = parseMt5History(input);
  console.log(`--- ${name}: ${r.trades.length} trades, ${r.skipped} skipped, error=${r.error ?? "none"}`);
  for (const t of r.trades) {
    console.log(
      `  ${t.ticket} ${t.symbol} ${t.direction} lot=${t.volume} open=${t.open_price} close=${t.close_price} ` +
        `openT=${t.open_time} closeT=${t.close_time} comm=${t.commission} swap=${t.swap} profit=${t.profit}`,
    );
  }
}
