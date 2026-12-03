import Link from "next/link";
import { redirect } from "next/navigation";
import { clientArticles } from "@/lib/client/cards";
import { requireClientPage } from "@/lib/client/guard";
import { pagesOff } from "@/lib/client/layouts";
import { LEGAL_LINKS, SOLUTIONS } from "@/lib/public-site/site-data";

export default async function ClientResourcesPage() {
  await requireClientPage("/client/resources");
  if ((await pagesOff()).includes("resources")) redirect("/client");
  const articles = await clientArticles(9);
  return (
    <div className="space-y-10">
      <div><h1 className="font-serif text-4xl">Resources</h1><p className="mt-2 text-lg text-muted-foreground">Articles, services and forms from SIG.</p></div>
      <section className="space-y-4">
        <h2 className="font-serif text-2xl">Articles</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {articles.map((a) => (
            <Link key={a.href} href={a.href} className="sig-dash-card block overflow-hidden">
              {a.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.image} alt="" loading="lazy" className="aspect-[16/9] w-full object-cover" />
              ) : null}
              <span className="block p-5"><span className="block text-lg font-semibold leading-snug">{a.title}</span><span className="mt-2 block text-sm text-muted-foreground">{a.minutes} min read</span></span>
            </Link>
          ))}
        </div>
      </section>
      <section className="space-y-4">
        <h2 className="font-serif text-2xl">Services</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {SOLUTIONS.map((s) => <Link key={s.href} href={s.href} className="sig-dash-card block p-5"><span className="block text-lg font-semibold">{s.title}</span><span className="mt-2 line-clamp-3 text-base text-muted-foreground">{s.summary}</span></Link>)}
        </div>
      </section>
      <section className="space-y-4">
        <h2 className="font-serif text-2xl">Forms and policies</h2>
        <ul className="flex flex-wrap gap-3">{LEGAL_LINKS.map((l) => <li key={l.label}><a href={l.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-lg border px-4 text-base hover:border-brand-gold">{l.label}</a></li>)}</ul>
      </section>
    </div>
  );
}
