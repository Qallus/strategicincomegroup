import Link from "next/link";
import { ArrowRight, Quote } from "lucide-react";
import { ButtonLink, CtaBand, PhaseCards, PlannerGrid, Section, SectionHeading } from "@/components/public-site/blocks";
import { SiteIcon } from "@/components/public-site/icons";
import { MarketStrip } from "@/components/public-site/market-strip";
import { PostCard } from "@/components/public-site/post-card";
import { CEO_BIO, IMPACT_GOAL, SOLUTIONS } from "@/lib/public-site/site-data";
import type { getAllPosts } from "@/lib/public-site/posts";

type Post = Awaited<ReturnType<typeof getAllPosts>>[number];

/**
 * Everything on the homepage below the hero. Shared by `/` and the alternative
 * `/home-2` homepage so both render the exact same sections.
 */
export function HomeSections({ posts }: { posts: Post[] }) {
  return (
    <>
      <MarketStrip />

      <Section>
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:items-end">
          <SectionHeading
            eyebrow="Our approach"
            title="The Three Phases of Wealth"
            description="Our comprehensive, proactive approach ensures we address your financial goals and objectives, using the most efficient methods available."
          />
          <p className="text-muted-foreground lg:pb-1">
            Strategic Income Group not only has the expertise to offer financial advice, but it has services to help facilitate the appropriate
            actions we recommend to our clients. We’ll construct a plan to help you achieve your goals utilizing one or several of our core services
            to keep you on track toward a meaningful and purpose-driven financial future.
          </p>
        </div>
        <div className="mt-12">
          <PhaseCards />
        </div>
        <div className="mt-8">
          <ButtonLink label="Learn More" href="/our-approach" variant="outline" />
        </div>
      </Section>

      <Section tone="navy">
        <div className="grid gap-10 lg:grid-cols-[1.3fr_1fr] lg:items-center">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-gold">Impact Goal</p>
            <p className="mt-5 font-serif text-3xl leading-snug sm:text-4xl">{IMPACT_GOAL}</p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            {[
              { k: "25,000", v: "people educated & inspired" },
              { k: "$1B+", v: "charitable & impact investing" },
              { k: "2013", v: "serving families since" },
              { k: "2", v: "Valley offices · Chandler & Peoria" },
            ].map((s) => (
              <div key={s.v} className="rounded-xl border border-white/10 bg-white/[0.04] p-5">
                <p className="font-serif text-3xl text-brand-gold">{s.k}</p>
                <p className="mt-1 text-sm text-white/65">{s.v}</p>
              </div>
            ))}
          </div>
        </div>
      </Section>

      <Section>
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <SectionHeading
            eyebrow="Strategic Income Group Services"
            title="Solutions for every season"
            description="At Strategic Income Group, we recognize that managing substantial wealth can be both a blessing and a challenge."
          />
          <ButtonLink label="View Services" href="/services" variant="outline" />
        </div>
        <div className="mt-12 grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2 lg:grid-cols-3">
          {SOLUTIONS.map((s) => (
            <Link key={s.title} href={s.href} className="group bg-card p-7 transition-colors hover:bg-muted/60">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg border bg-background text-primary">
                <SiteIcon name={s.icon} className="h-5 w-5" />
              </span>
              <h3 className="mt-5 font-serif text-2xl">{s.title}</h3>
              <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted-foreground">{s.summary}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary">
                Learn More <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          ))}
        </div>
      </Section>

      <PlannerGrid cutouts />

      <Section>
        <div className="grid items-center gap-12 lg:grid-cols-[0.9fr_1.1fr]">
          {/* Full-length cutout that steps past the section's bottom edge onto the next
              section (the negative margin is the section's bottom padding plus the overlap;
              z-10 keeps him in front of the next section). Sits toward the text on desktop. */}
          <div className="relative z-10 order-last -mb-24 flex w-full justify-center self-end md:-mb-32 lg:order-none lg:justify-end lg:pr-4">
            <div className="relative">
              <div className="absolute -inset-x-16 bottom-28 top-10 rounded-full bg-gradient-to-b from-brand-gold/20 to-transparent blur-3xl" aria-hidden />
              <div className="absolute -bottom-1 left-1/2 h-5 w-52 -translate-x-1/2 rounded-[50%] bg-black/25 blur-md dark:bg-black/60" aria-hidden />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/team/hero/mike-gauthier-tan-suit-cutout.webp"
                alt="Mike Gauthier, CFP®"
                width={427}
                height={1203}
                className="relative h-[480px] w-auto sm:h-[560px] lg:h-[640px]"
              />
            </div>
          </div>
          <div>
            <SectionHeading eyebrow="Meet our CEO" title="Mike Gauthier" description="Founder & CEO of Strategic Income Group" />
            <p className="mt-6 leading-relaxed text-muted-foreground">{CEO_BIO}</p>
            <blockquote className="mt-6 flex gap-3 rounded-xl border bg-muted/40 p-5 text-sm italic text-muted-foreground">
              <Quote className="h-5 w-5 shrink-0 text-gold" />
              In the same way, let your light shine before others, that they may see your good deeds and glorify your father in heaven. — Matthew 5:16
            </blockquote>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink label="CEO Profile" href="/team/michael-gauthier" />
              <ButtonLink label="Meet Our Team" href="/team" variant="outline" />
            </div>
          </div>
        </div>
      </Section>

      {posts.length ? (
        <Section tone="muted">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <SectionHeading eyebrow="Resources" title="Strategic Insights" description="Financial planning resources, investment, trusts and retirement planning articles." />
            <ButtonLink label="All resources" href="/resources" variant="outline" />
          </div>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {posts.map((p) => (
              <PostCard key={p.slug} post={p} />
            ))}
          </div>
        </Section>
      ) : null}

      <CtaBand />
    </>
  );
}
