const KEY = 'istiqlol.tickets.v1';

export function loadTickets() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

export function addTicket(t) {
  const list = [t, ...loadTickets()];
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // storage full: keep the photos of the newest ticket only
    list.forEach((x, i) => {
      if (i > 0) x.img = null;
    });
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      /* ignore */
    }
  }
  return t;
}

export const boughtSet = () => new Set(loadTickets().map((t) => `${t.matchId}:${t.block}:${t.row}:${t.seat}`));
