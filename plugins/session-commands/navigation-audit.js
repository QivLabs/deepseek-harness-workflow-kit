(() => {
  const visible = el => {
    const style = getComputedStyle(el)
    return el.getClientRects().length > 0 && style.visibility !== 'hidden' && style.display !== 'none'
  }
  const all = selector => [...document.querySelectorAll(selector)]
  const issues = []
  const flag = (kind, index) => issues.push({ kind, index })
  const width = document.documentElement.clientWidth
  if (document.documentElement.scrollWidth > width + 1) flag('horizontal-scroll', 0)
  const ids = new Set()
  all('[id]').forEach((el, i) => {
    if (ids.has(el.id) && el.id) flag('duplicate-id', i)
    ids.add(el.id)
  })
  const navs = all('nav,[role="navigation"]').filter(visible)
  let spaLinks = 0
  const isRoute = hash => /^#!?\//.test(hash)
  const route = hash => hash.replace(/^#!?/, '').split(/[?#]/, 1)[0].replace(/\/+$/, '')
  navs.forEach((nav, i) => {
    const active = [...nav.querySelectorAll('[aria-current="page"]')].filter(el =>
      visible(el) && el.closest('nav,[role="navigation"]') === nav)
    if (active.length > 1) flag('multiple-current-pages', i)
    if (isRoute(location.hash)) {
      const links = [...nav.querySelectorAll('a[href]')].filter(a => visible(a) && a.closest('nav,[role="navigation"]') === nav)
      const current = links.filter(a => isRoute(a.getAttribute('href')) && route(a.hash) === route(location.hash))
      if (current.length === 1 && !current[0].matches('[aria-current="page"]')) flag('wrong-current-route', i)
    }
  })
  const controls = all('header a,nav a,footer a,[role="navigation"] a,[role="contentinfo"] a,header button,nav button,footer button,[role="navigation"] button').filter(visible)
  controls.forEach((el, i) => {
    const r = el.getBoundingClientRect()
    if (r.left < -1 || r.right > width + 1) flag('outside-viewport', i)
    if (!el.textContent.trim() && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') &&
        !el.querySelector('img[alt]:not([alt=""]),svg title') && !el.title) flag('check-name', i)
    const targets = el.getAttribute('aria-controls')?.trim().split(/\s+/)
    if (targets?.some(id => !ids.has(id))) flag('missing-controlled-element', i)
    if (el.tagName !== 'A') return
    const href = el.getAttribute('href')?.trim()
    if (!href || href === '#' || /^javascript:/i.test(href)) flag('placeholder-link', i)
    else if (isRoute(href)) {
      spaLinks++
      try { decodeURIComponent(href.slice(1)) } catch { flag('malformed-route', i) }
    } else if (href.startsWith('#')) {
      try {
        const id = decodeURIComponent(href.slice(1))
        if (!ids.has(id) && !document.getElementsByName(id).length) flag('missing-anchor', i)
      } catch { flag('malformed-anchor', i) }
    }
  })
  all('h1,h2,h3,button,a,p,label,input,textarea,select,[role="button"]').filter(visible).forEach((el, i) => {
    const r = el.getBoundingClientRect()
    if (r.bottom < 0 && getComputedStyle(el).position === 'fixed') return
    if (r.width > 2 && !controls.includes(el) && (r.left < -1 || r.right > width + 1)) flag('text-outside-viewport', i)
    if (el.clientWidth > 2 && el.clientHeight > 2) {
      const style = getComputedStyle(el)
      if ((/hidden|clip/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 2) ||
          (/hidden|clip/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 2)) flag('text-clipped', i)
    }
  })
  const main = document.querySelector('main')
  const footer = document.querySelector('body > footer,main ~ footer,[role="contentinfo"]')
  if (main && footer && visible(footer)) {
    const r = footer.getBoundingClientRect()
    if (r.top + 1 < main.getBoundingClientRect().bottom) flag('check-footer-overlap', 0)
    if (document.documentElement.scrollHeight <= innerHeight + 1 && r.bottom + 2 < innerHeight) flag('check-footer-gap', 0)
  }
  return { width, navs: navs.length, controls: controls.length, spaLinks, footers: all('footer,[role="contentinfo"]').filter(visible).length, issues }
})
