// ============================================================================
// TRIP BAR (backlog "Next", decision #82): the whole trip end to end in one calm
// horizontal bar at the top of the Plan page.
//
//   home → flight → city → nights at the stay → (2 cities: the hop → city 2 → nights)
//   → flight home, with a date under each point.
//
// Plain code from the plan's chosen flights and stays only (no call, no cost), so a
// swapped flight or stay redraws it. Stays are sized by their nights; a flight or a
// hop has one fixed weight (a default, not a rule about the trip).
// ============================================================================

import { localDate, fmtDay, fmtDuration } from './time.js';
import { multiParts } from '../trip/present.js';

/** A flight's or hop's share of the bar, against a stay's nights. */
export const TB_FLY_WEIGHT = 1.75;

const tbCity = (code, airports) => (airports && airports[code] ? airports[code].city : code);
const tbNights = (n) => `${n} night${n === 1 ? '' : 's'}`;
const tbStops = (d) => (d.stops === 0 ? 'nonstop' : `${d.stops} stop${d.stops === 1 ? '' : 's'}`);
const tbPoint = (date, place = '') => ({ date, day: date ? fmtDay(date) : '', place });

function tbFly(d, toName, target, word) {
  const dep = localDate(d.dep);
  const arr = localDate(d.arr);
  return {
    kind: 'fly', weight: TB_FLY_WEIGHT, target,
    title: fmtDuration(d.journey_min), sub: tbStops(d),
    start: tbPoint(dep),
    sr: `${word} to ${toName}: leaves ${fmtDay(dep)}, arrives ${fmtDay(arr)}, ${fmtDuration(d.journey_min)}, ${tbStops(d)}`,
    arr,
  };
}

function tbStay(s, city, target, tone) {
  return {
    kind: 'stay', weight: Math.max(1, s.nights || 1), target, tone,
    title: city, sub: `${tbNights(s.nights)} · ${s.name}`,
    start: tbPoint(s.check_in_date),
    sr: `${tbNights(s.nights)} in ${city} at ${s.name}, ${fmtDay(s.check_in_date)} to ${fmtDay(s.check_out_date)}`,
    out: s.check_out_date,
  };
}

/**
 * The bar: { segs, end, label }. ctx = { brief, places, airports }.
 * seg = { kind: 'fly'|'stay'|'ground', weight, target, title, sub, start: { date, day, place }, sr, tone? }.
 * target names the Plan page part it scrolls to: 'flight' | 'stay' (1 city), 'leg:<key>' | 'stay:<i>' (2 cities).
 * The first point and the end carry the home city's name; the stays name their cities.
 */
export function tripBar(plan, ctx) {
  const ap = ctx.airports;
  const segs = [];
  let homeName = '';
  let end = null;
  if (plan.stays) {
    // Trip model P5: any shape, in trip order (out when it flies there, each hop, each stop, home when it flies back).
    const P = multiParts(plan, ctx.brief, ctx.places);
    const outLeg = P.legs.find((l) => l.key === 'out' || l.round);
    const od = outLeg && outLeg.flight && outLeg.flight.directions[0];
    homeName = od ? tbCity(od.from, ap) : P.origin;
    let hm = null;
    let lastOut = '';
    for (const it of P.order) {
      if (it.leg) {
        const l = it.leg;
        const d = l.flight && l.flight.directions[0];
        // Roadmap #7: a round-trip fare flies out here and home after the stop (the same target: one card on the page).
        if (l.round && l.flight && l.flight.directions[1]) hm = l.flight.directions[1];
        if (l.key === 'home') { hm = d; if (d) segs.push(tbFly(d, l.end === P.origin || !l.end ? homeName || tbCity(d.to, ap) : l.end, 'leg:home', l.short === 'Home' ? 'Flight home' : 'Flight')); continue; }
        const to = P.stops[l.into];
        if (d) segs.push(tbFly(d, to.name, `leg:${l.key}`, 'Flight'));
        else if (l.none) {
          const how = l.mode === 'ground' ? 'Train or bus' : 'On your own';
          segs.push({ kind: 'ground', weight: TB_FLY_WEIGHT, target: '', title: how, sub: 'not in this plan',
            start: tbPoint(lastOut), sr: `${how} to ${to.name}, ${fmtDay(lastOut)} (not in this plan)` });
        }
      } else {
        const st = it.stop;
        // A one-way's end at their own place (0 nights): where the trip ends, not a stay; the trip ends on landing.
        if (st.si < 0 && st.nights === 0) { const f = segs[segs.length - 1]; lastOut = f && f.arr ? f.arr : st.checkOut; continue; }
        const s = st.si >= 0 ? plan.stays[st.si] : { name: 'your own place', nights: st.nights, check_in_date: st.checkIn, check_out_date: st.checkOut };
        segs.push(tbStay(s, st.name, st.si >= 0 ? `stay:${st.si}` : '', P.order.filter((x) => x.stop).indexOf(it) % 2));
        lastOut = s.check_out_date;
      }
    }
    const rl = P.legs.find((l) => l.round);
    if (rl && hm) segs.push(tbFly(hm, homeName || tbCity(hm.to, ap), `leg:${rl.key}`, 'Flight home'));
    const lastStay = plan.stays.length ? plan.stays[plan.stays.length - 1].check_out_date : lastOut;
    end = hm ? tbPoint(localDate(hm.arr), homeName || tbCity(hm.to, ap)) : tbPoint(lastOut || lastStay);
  } else {
    const [od, back] = plan.flight.directions;
    const s = plan.stay;
    const city = ctx.places && ctx.brief && ctx.places.cities[ctx.brief.destination.value]
      ? ctx.places.cities[ctx.brief.destination.value].name : tbCity(od.to, ap);
    homeName = tbCity(od.from, ap);
    segs.push(tbFly(od, city, 'flight', 'Flight'));
    segs.push(tbStay(s, city, 'stay', 0));
    if (back) segs.push(tbFly(back, homeName, 'flight', 'Flight home'));
    end = back ? tbPoint(localDate(back.arr), homeName) : tbPoint(s.check_out_date);
  }
  if (segs.length) segs[0].start.place = homeName;
  // A flight that lands on a later day than it left: the next point (the check-in) shows the landing.
  segs.forEach((x, i) => { if (x.kind === 'fly' && segs[i + 1] && segs[i + 1].kind === 'stay' && x.arr > segs[i + 1].start.date) segs[i + 1].start = tbPoint(x.arr); });
  const nights = segs.filter((x) => x.kind === 'stay').reduce((n, x) => n + x.weight, 0);
  const span = segs[0] && segs[0].start.day !== end.day ? `${segs[0].start.day} to ${end.day}` : end.day;
  const label = `Your trip at a glance: ${span}${nights ? `, ${tbNights(nights)}` : ''}`;
  return { segs, end, label };
}
