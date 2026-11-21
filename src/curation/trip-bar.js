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
import { multiParts } from './present-multi.js';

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
    const { legs, cities, mode } = multiParts(plan, ctx.brief, ctx.places);
    const [out, hop, home] = legs;
    const od = out.flight && out.flight.directions[0];
    homeName = od ? tbCity(od.from, ap) : '';
    if (od) segs.push(tbFly(od, cities[0].name, 'leg:out', 'Flight'));
    plan.stays.forEach((s, i) => {
      if (i === 1) {
        const hd = hop.flight && hop.flight.directions[0];
        if (hd) segs.push(tbFly(hd, cities[1].name, 'leg:between', 'Flight'));
        else {
          const how = mode === 'ground' ? 'Train or bus' : 'On your own';
          segs.push({ kind: 'ground', weight: TB_FLY_WEIGHT, target: '', title: how, sub: 'not in this plan',
            start: tbPoint(plan.stays[0].check_out_date), sr: `${how} to ${cities[1].name}, ${fmtDay(plan.stays[0].check_out_date)} (not in this plan)` });
        }
      }
      segs.push(tbStay(s, cities[i].name, `stay:${i}`, Math.min(i, 1)));
    });
    const hm = home.flight && home.flight.directions[0];
    if (hm) segs.push(tbFly(hm, homeName || tbCity(hm.to, ap), 'leg:home', 'Flight home'));
    end = hm ? tbPoint(localDate(hm.arr), homeName || tbCity(hm.to, ap)) : tbPoint(plan.stays[plan.stays.length - 1].check_out_date);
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
  const label = `Your trip at a glance: ${segs[0] ? segs[0].start.day : ''} to ${end.day}, ${tbNights(nights)}`;
  return { segs, end, label };
}
