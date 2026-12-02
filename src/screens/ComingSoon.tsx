const PLANNED: Record<string, { title: string; text: string }> = {
  updates: {
    title: 'Updates',
    text: 'Pick the topics you follow, and each morning this page will show 5 recent news stories per topic plus summaries of related bills, with congress.gov links.',
  },
  floor: {
    title: 'Floor',
    text: "Live C-SPAN coverage of the House and Senate floors, today's topics, and a \"this day in Congress\" summary for any past date.",
  },
  bills: {
    title: 'Bills',
    text: 'Browse congress.gov bills. Press "Summarize this" for a plain-English summary (the official Congressional Research Service summary when there is one).',
  },
  jobs: {
    title: 'Jobs',
    text: 'Official House and Senate job boards plus recent DC-area postings from offices, think tanks and firms, with Republican, Democrat and no-preference modes.',
  },
};

export function ComingSoon({ page }: { page: string }) {
  const p = PLANNED[page];
  return (
    <section>
      <h1>{p.title}</h1>
      <div className="empty">
        <p>
          <strong>Coming soon.</strong>
        </p>
        <p className="muted">{p.text}</p>
      </div>
    </section>
  );
}
