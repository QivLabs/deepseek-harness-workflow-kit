const routes = [
  ['accessibility', /\b(accessibility|wcag|screen reader|aria-label)\b/],
  ['database-migrations', /\b(database migration\w*|migrate (?:the )?(?:database|tables?)|prisma migrate|alembic)\b/],
  ['frontend-ui', /\b(navbar\w*|navlink\w*|nav bar|navigation bar|mobile menu|footer\w*|landing page|match (?:the )?page to (?:the )?(?:image|screenshot)|(?:build|design) (?:a )?dashboard|web design|frontend|front[ -]end|responsive|ui[ /-]ux|ux[ /-]ui|html|css|tailwind)\b/],
  ['browser-qa', /\b(browser qa|test\w* in (?:chrome|browser)|playwright)\b/],
  ['api-design', /\b(rest api|api endpoints?|api design|openapi|design\w* (?:an |the )?api)\b/],
  ['systematic-debugging', /\b(debug(?:ging)?|stack trace|segfault|crash\w*|compilation error|build failed|tests? (?:fail|failed))\b/],
  ['php-development', /\b(php|laravel|symfony)\b/],
  ['mysql-patterns', /\b(mysql|mariadb)\b/],
  ['rust-testing', /\b(cargo test|rust tests?|tests? (?:in |for )?rust)\b/],
  ['rust-patterns', /\b(rust|cargo (?:build|check|clippy))\b|\.rs\b/],
  ['kotlin-development', /\b(kotlin|gradle|gradlew)\b|\.kts?\b/],
  ['python-development', /\b(python|pytest|django|flask|fastapi)\b|\.py\b/],
  ['coding-standards', /\b(javascript|typescript|node\.js)\b|\.[cm]?[jt]sx?\b/],
  ['tdd-workflow', /\b(tdd|test.driven development)\b/],
  ['verification-loop', /\b(verify (?:the |my )?changes|verify before committing)\b/],
]

const buildSite = /\b(?:build|create|make|redesign|design)(?: (?:me|the|a|an|my|our|new|responsive|modern|complete|company|business|multipage|static|html|web)){0,5} (?:web[ -]?)?site\b(?!-[a-z])/
const siteFeature = /\b(?:contact (?:page|form)|cookies? (?:banner|consent|policy)|terms and conditions|privacy policy (?:page|for (?:my |the )?(?:web)?site)|htaccess|hattces)\b/
const searchPage = /\b(?:seo|sitemap(?:\.xml)?|robots\.txt|meta (?:keywords|description)|rel=["']canonical|canonical (?:urls?|tag)|(?:add|fix|configure|check) (?:a |the )?canonical|hreflang|(?:h1|h2) (?:and )?h[23])\b/

function normalize(input) {
  return input.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[\x60]{3}[\s\S]*?(?:[\x60]{3}|$)|https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
}

// Short progress-only questions may name a technology without requesting new work.
function progressOnly(text) {
  const question = text.trim().replace(/[?!.？。！]+$/, '').trim()
  if (question.length > 100) return false
  if (/^(?:how (?:much longer|far along are you)|what are you doing|(?:what(?:'s| is) (?:the )?)?(?:status|progress)(?: update)?|any update[s]?)(?: (?:on|with|for) (?:the )?[\w.+#-]+(?: [\w.+#-]+){0,2})?$/.test(question)) return true
  if (/^(?:现在|目前)?(?:进度如何|进展如何|还要多久|你在做什么|到哪了)$|^[\w.-]{1,20}(?:的)?(?:进度如何|进展如何|还要多久)$/.test(question)) return true
  if (/^(?:ce (?:mai )?faci|cat (?:mai ai|mai dureaza|ai avansat)|cum (?:merge|stai)|unde ai ajuns|care (?:e|este) (?:statusul|progresul)|ai terminat)(?: (?:cu|la|pentru) [\w.+#-]+(?: [\w.+#-]+){0,2})?$/.test(question)) return true
  return false
}

// Keep stop-time nudges out of analysis-only tasks, including later corrections.
export function limitedRequest(input) {
  if (typeof input !== 'string' || input.length > 12000) return true
  const text = normalize(input)
  if (/\b(?:doar (?:analiz\w*|audit|citire|explica\w*|verific\w*|raport)|numai (?:analiz\w*|citire|audit)|fara (?:sa )?(?:modific\w*|edit\w*|teste|execut\w*|schimb\w*)|nu (?:mai )?(?:modifica|edita|schimba|rula|executa|folosi|atinge)|nu vreau (?:sa |niciun fel de )?(?:schimb\w*|modific\w*))\b|^(?:te rog[,]? )?(?:analizeaza|explica|auditeaza|verifica|inspecteaza|descrie|de ce|cum functioneaza)\b/.test(text)) return true
  if (/(?:只读|仅分析|只分析|仅审查|只审查|只需解释|只检查|仅检查|仅审核|不要执行|禁止修改|不做修改|无需修改|不要修改|不要改动|不要运行|不运行测试|不准(?:修改|更改|改动|写|编辑|执行|运行|动)?|审计|请解释)/.test(text)) return true
  if (/\b(?:audit[ -]?only|only audit|no modifications|do not modify|don['’]?t modify|do not touch|no code changes)\b/.test(text)) return true
  return /\b(?:read[ -]?only|analysis[ -]?only|review[ -]?only|report[ -]?only|(?:only|just) (?:review|explain|analy[sz]e|inspect|report)|(?:no|do not|don['’]?t|never|without|skip|avoid) (?:any |running )?(?:edit\w*|implement\w*|execut\w*|test\w*|verif\w*|change\w*|writ\w*|run\w*|checks?|build\w*(?! (?:a |an |the )?(?:web)?site\b)|playwright|browser))\b/.test(text) ||
    /^(?:please )?(?:analy[sz]e|explain|audit|review|inspect|what is|why)\b/.test(text)
}

const projectRoutes = {
  'JS/TS': 'coding-standards', PHP: 'php-development', Rust: 'rust-patterns',
  Gradle: 'kotlin-development', Python: 'python-development', SQL: 'sql-development'
}

// An explicit positive task before a narrow exclusion can still be routed.
// Keep verification nudges disabled when the request contains restrictions.
function allowedTask(text) {
  const match = /^((?:please )?(?:fix|repair|build|create|implement|update|change|design)\b[^,;.!?]+)[,;]\s*(?:do not|don['’]?t) (?:change|edit|touch|modify) (?:the )?([\w.-]+(?: [\w.-]+){0,3})[.!]?$/i.exec(text)
  if (match && !/\b(?:anything|any|code|files?|project|source|repo|repository|app|all|it|this|that)\b/.test(match[2]) &&
      !match[2].split(' ').some(word => match[1].includes(word))) return match[1]
  const ro = /^((?:repara|construieste|creeaza|implementeaza|actualizeaza|modifica)\b[^,;.!?]+)[,;]\s*nu (?:modifica|edita|schimba|atinge) (baza de date|backendul|meniul|formularul de contact|css|stilurile)[.!]?$/.exec(text)
  if (ro && !ro[1].includes(ro[2])) return ro[1]
  const zh = /^((?:请)?(?:修复|实现|创建|优化)[^，。；]+)[，；]不要(?:修改|改动)(数据库|后端|前端|样式|导航栏|菜单)[。]?$/.exec(text)
  if (zh && !zh[1].includes(zh[2])) return zh[1]
}

export function chooseSkill(input, projects = []) {
  if (typeof input !== 'string' || input.length > 3000) return
  let text = normalize(input)
  if (progressOnly(text)) return
  if (limitedRequest(input)) {
    text = allowedTask(text)
    if (!text || limitedRequest(text)) return
  }
  if (/技能|不要使用|禁止使用|无需使用|^(?:请)?(?:分析|解释|审查|审核|检查一下|为什么)/.test(text)) return
  if (/(?:^|\s)\/[a-z][\w-]*(?:\s|$)|\b(?:skill\w*|without skills|no skills)\b/.test(text)) return
  text = text.replace(/\b(?:skip|avoid|except|no|without|do not|don['’]?t)\b.*?(?=[.,;!?]|\b(?:but|instead|only)\b|$)/g, ' ')
  text = text.replace(/(?:不要|无需|避免|不含|除了)[^，。；,;]*/g, ' ')
  if (/\b(?:skill\w*|fara skill\w*|nu utiliza)\b/.test(text)) return
  text = text.replace(/\b(?:fara|exceptand|evita)\b[^,;.]+/g, ' ')
  if (/\b(?:construieste|creeaza|refa|realizeaza|dezvolta|fa)(?: (?:un|o|nou|modern|web|complet|pentru|mine)){0,4} (?:site|site-ul|website|pagina web)\b|\bformular(?:ul)? de contact\b/.test(text)) return 'website-delivery'
  if (/\b(?:meniu(?:l)? mobil|bara de navigare|subsolul paginii|interfata web|pagina de prezentare)\b/.test(text)) return 'frontend-ui'
  if (/\b(?:accesibilitate\w*|cititor de ecran)\b/.test(text)) return 'accessibility'
  if (/\b(?:migrarea bazei de date|migreaza baza de date)\b/.test(text)) return 'database-migrations'
  if (/\b(?:testeaza in browser|testeaza in chrome)\b/.test(text)) return 'browser-qa'
  if (/(?:创建|搭建|制作|设计|重做|开发).{0,14}网站|联系表单/.test(text)) return 'website-delivery'
  if (/搜索引擎优化|站点地图/.test(text)) return 'seo'
  if (/移动菜单|手机菜单|移动端菜单|导航栏|页脚|响应式|前端|落地页|网页布局/.test(text)) return 'frontend-ui'
  if (/无障碍|屏幕阅读器/.test(text)) return 'accessibility'
  if (/数据库迁移/.test(text)) return 'database-migrations'
  if (/浏览器测试/.test(text)) return 'browser-qa'
  if (/接口设计/.test(text)) return 'api-design'
  if (buildSite.test(text) || siteFeature.test(text)) return 'website-delivery'
  if (/\b(email|e-mail|mail|pdf|word|document|print)\b/.test(text) && /\bfooter/.test(text)) return
  if (searchPage.test(text)) return 'seo'
  const direct = routes.find(([, pattern]) => pattern.test(text))?.[0]
  if (direct) return direct
  if (/\b(?:sql|postgresql)\b|\.sql\b/.test(text)) return 'sql-development'
  if (/\b(?:no|without|avoid|skip|don['’]?t)\b/.test(normalize(input))) return
  const stacks = [...projects]
  if (stacks.length !== 1 || !/\b(?:fix|repair|refactor\w*|implement\w*|test)\b/.test(text)) return
  if (stacks[0] === 'Rust' && /\btest\w*/.test(text)) return 'rust-testing'
  return projectRoutes[stacks[0]]
}
