import { FC } from "react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import {
  Compass, ArrowRight, Code2, Database, ShieldCheck, Sprout,
  Wallet, Boxes, BrainCircuit, GraduationCap, BriefcaseBusiness,
  Workflow, Globe2, Lightbulb,
} from "lucide-react";

const solutions = [
  { icon: Workflow, title: "Productivity & Digital Workspaces", description: "Digital work environments and productivity tools that help people organise work, collaborate and manage everyday tasks." },
  { icon: Compass, title: "Information Solutions", description: "Information discovery, business information, research and verification support to help people and organisations make informed decisions." },
  { icon: Sprout, title: "Agriculture & Climate Intelligence", description: "AgroClimate brings together agricultural information, climate insights and practical tools that support farm and agricultural operations." },
  { icon: ShieldCheck, title: "Cybersecurity", description: "DataLens supports authorised security auditing, monitoring and intelligence for digital services, infrastructure and connected systems." },
  { icon: Wallet, title: "Financial Operations", description: "SikaSEM is designed to support financial operations, oversight, workflow visibility and management for financial entities." },
  { icon: Boxes, title: "Inventory & Business Management", description: "Inventra provides tools for inventory, sales and related business management processes." },
  { icon: BrainCircuit, title: "Artificial Intelligence", description: "Dipa is our AI initiative, developed to support intelligent capabilities across research, security and practical applications." },
  { icon: GraduationCap, title: "Career & Education", description: "Adesua supports learning and career development, while our Career Development and Exploration Programme extends career awareness to learners." },
];

const principles = [
  { icon: Lightbulb, title: "Solve practical problems", description: "We begin with the real need—understanding the challenge, the people involved and the outcome a solution should support." },
  { icon: Code2, title: "Build useful digital systems", description: "We develop and bring together software, information systems and technology capabilities around clear operational purposes." },
  { icon: Database, title: "Make information useful", description: "We place value on organised data, relevant information and clear insight that can support better decisions and more effective work." },
  { icon: ShieldCheck, title: "Consider security and trust", description: "Security, responsible access and the appropriate handling of information are important considerations in the systems we provide." },
];

const AboutUs: FC = () => (
  <main className="w-full">
    <section className="relative overflow-hidden bg-gradient-to-br from-primary via-primary/95 to-primary/85 px-6 py-24 text-primary-foreground lg:py-32">
      <div aria-hidden="true" className="pointer-events-none absolute -left-24 top-0 h-72 w-72 rounded-full bg-white/10 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 bottom-0 h-80 w-80 rounded-full bg-accent/20 blur-3xl" />
      <div className="relative z-10 mx-auto max-w-5xl text-center">
        <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.55 }}>
          <span className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary-foreground"><Globe2 className="h-4 w-4" /> About Amineva Global</span>
          <h1 className="text-4xl font-bold leading-tight tracking-tight md:text-6xl">Technology solutions for the way we work, operate and grow.</h1>
          <p className="mx-auto mt-6 max-w-3xl text-base leading-8 text-primary-foreground/85 md:text-xl">Amineva Global is an InfoTech solution provider developing digital products, software environments and technology-driven solutions that help individuals, businesses and institutions manage operations, work with information, strengthen systems and respond to practical challenges.</p>
          <Link to="/explore" className="mt-9 inline-flex items-center gap-2 rounded-xl bg-accent px-7 py-3.5 text-sm font-semibold text-accent-foreground transition hover:bg-accent/90">Explore Our Solutions <ArrowRight className="h-4 w-4" /></Link>
        </motion.div>
      </div>
    </section>

    <section className="mx-auto grid max-w-7xl gap-10 px-6 py-20 lg:grid-cols-12 lg:items-start">
      <div className="lg:col-span-5">
        <span className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">Who we are</span>
        <h2 className="mt-3 text-3xl font-bold tracking-tight text-foreground md:text-4xl">We turn technology into practical solutions.</h2>
      </div>
      <div className="space-y-5 text-sm leading-7 text-muted-foreground md:text-base lg:col-span-7">
        <p>Technology should do more than provide access to digital tools. It should help people solve problems, organise information, improve processes and carry out their work with greater clarity and control. This belief guides the work of Amineva Global.</p>
        <p>We build and develop solutions across different areas of need—from productivity and information services to agriculture, cybersecurity, financial operations, inventory management, artificial intelligence and education. Each solution has its own purpose, while forming part of a broader technology ecosystem.</p>
        <p>Our work combines software development, digital systems, information and applied technology. We aim to make these capabilities useful in real operating environments and adaptable to the needs of the people and organisations using them.</p>
      </div>
    </section>

    <section className="border-y border-border bg-secondary/40 px-6 py-20">
      <div className="mx-auto max-w-7xl">
        <div className="mx-auto mb-12 max-w-3xl text-center">
          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">Our solutions</span>
          <h2 className="mt-3 text-3xl font-bold text-foreground md:text-4xl">A connected range of digital capabilities</h2>
          <p className="mt-4 text-sm leading-6 text-muted-foreground">Our solutions environment brings together products and services designed for different operational, informational and development needs.</p>
        </div>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {solutions.map((item, index) => (
            <motion.article key={item.title} initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: index * 0.04 }} className="rounded-2xl border border-border bg-card p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-md">
              <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><item.icon className="h-5 w-5" /></div>
              <h3 className="font-semibold text-foreground">{item.title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.description}</p>
            </motion.article>
          ))}
        </div>
        <div className="mt-8 text-center">
          <Link to="/explore" className="inline-flex items-center gap-2 rounded-xl border border-primary/25 px-6 py-3 text-sm font-semibold text-primary transition hover:bg-primary/5">View the Solutions Environment <ArrowRight className="h-4 w-4" /></Link>
        </div>
      </div>
    </section>

    <section className="mx-auto max-w-7xl px-6 py-20">
      <div className="mx-auto mb-12 max-w-3xl text-center">
        <span className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">How we work</span>
        <h2 className="mt-3 text-3xl font-bold text-foreground md:text-4xl">Purpose first. Technology in service of people.</h2>
      </div>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {principles.map((item, index) => (
          <motion.article key={item.title} initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: index * 0.05 }} className="rounded-2xl border border-border bg-card p-6">
            <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><item.icon className="h-5 w-5" /></div>
            <h3 className="font-semibold text-foreground">{item.title}</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.description}</p>
          </motion.article>
        ))}
      </div>
    </section>

    <section className="border-y border-border bg-secondary/40 px-6 py-16">
      <div className="mx-auto grid max-w-7xl gap-8 md:grid-cols-2">
        <article>
          <BriefcaseBusiness className="h-7 w-7 text-accent" />
          <h2 className="mt-4 text-xl font-bold text-foreground">Technology for organisations and individuals</h2>
          <p className="mt-3 text-sm leading-7 text-muted-foreground">We serve a range of users, including businesses, professionals, institutions and individuals. Our solutions are developed to address specific needs rather than force every user into the same system or workflow.</p>
        </article>
        <article>
          <GraduationCap className="h-7 w-7 text-accent" />
          <h2 className="mt-4 text-xl font-bold text-foreground">Innovation with a wider purpose</h2>
          <p className="mt-3 text-sm leading-7 text-muted-foreground">Alongside our technology work, Amineva Global supports initiatives such as the Career Development and Exploration Programme, extending learning, exposure and opportunity to young people.</p>
        </article>
      </div>
    </section>

    <section className="bg-gradient-to-r from-primary to-primary/90 px-6 py-20 text-center text-primary-foreground">
      <Compass className="mx-auto h-8 w-8 text-accent" />
      <h2 className="mt-4 text-3xl font-bold md:text-4xl">Explore what technology can make possible.</h2>
      <p className="mx-auto mt-4 max-w-2xl text-sm leading-7 text-primary-foreground/80">Discover the Amineva Global solutions environment and find the digital tools and services designed around your needs.</p>
      <Link to="/explore" className="mt-8 inline-flex items-center gap-2 rounded-xl bg-accent px-7 py-3.5 text-sm font-semibold text-accent-foreground hover:bg-accent/90">Explore Solutions <ArrowRight className="h-4 w-4" /></Link>
    </section>
  </main>
);

export default AboutUs;
