import { FC } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { FileText, Sheet, Presentation, ClipboardList, FolderOpen, ArrowRight, Save, Share2, ShieldCheck } from "lucide-react";

const fadeUp = {
  hidden: { opacity: 0, y: 30 },
  visible: (i: number) => ({ opacity: 1, y: 0, transition: { delay: i * 0.1, duration: 0.5 } }),
};

const workspaceEntry = "/?authRedirect=%2Fworkspace";

const WorkspacePage: FC = () => {
  const modules = [
    { icon: FileText, name: "Amineva Docs", note: "Create and edit documents", live: true },
    { icon: Presentation, name: "Amineva Slides", note: "Build and present slide decks", live: true },
    { icon: Sheet, name: "Amineva Sheets", note: "Organise data and calculate", live: true },
    { icon: FolderOpen, name: "Amineva Drive", note: "Save and manage your files", live: true },
    { icon: ClipboardList, name: "Amineva Forms", note: "Create forms and collect responses", live: true },
  ];

  const pillars = [
    { icon: FileText, title: "Create your work", desc: "Write and format documents, build spreadsheets, prepare presentations, and create forms from your Workspace account." },
    { icon: Save, title: "Keep everything in Amineva Drive", desc: "Save and organise your documents, sheets, slides, forms, and other files in one central place, associated with your Workspace account." },
    { icon: Share2, title: "Share and collaborate", desc: "Share supported documents and forms through links, manage access, and keep your work organised." },
  ];

  return (
    <div className="w-full">
      <section className="relative py-24 lg:py-32 overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-primary to-primary/80" />
        <div className="relative z-10 max-w-5xl mx-auto text-center px-6">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-accent/20 text-accent text-sm font-medium mb-6">
              <FileText className="h-4 w-4" /> Workspace · Productivity & File Management
            </div>
            <h1 className="text-4xl md:text-6xl font-bold text-primary-foreground mb-6">
              Your work, created and organised in one place.
            </h1>
            <p className="text-lg text-primary-foreground/80 max-w-3xl mx-auto mb-8">
              Amineva Workspace is the productivity environment within Amineva Global. Sign in with your Workspace account to create and edit documents, spreadsheets, presentations and forms, then save and organise your work in Amineva Drive. Your Workspace account is the account used across these productivity tools.
            </p>
            <Link to={workspaceEntry} className="inline-flex items-center gap-2 px-8 py-3.5 rounded-lg bg-accent text-accent-foreground font-semibold hover:bg-accent/90 transition text-lg">
              Open Workspace <ArrowRight className="h-5 w-5" />
            </Link>
          </motion.div>
        </div>
      </section>

      <section className="max-w-6xl mx-auto py-20 px-6">
        <div className="text-center mb-12">
          <span className="text-sm font-semibold text-accent uppercase tracking-wider">Workspace tools</span>
          <h2 className="text-3xl md:text-4xl font-bold text-foreground mt-2">Five connected productivity tools</h2>
          <p className="text-muted-foreground mt-3 max-w-3xl mx-auto">
            Each tool supports a different part of your work. Use the same Workspace account to create, manage and store your files.
          </p>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {modules.map((m, i) => (
            <motion.div key={m.name} initial="hidden" whileInView="visible" viewport={{ once: true }} variants={fadeUp} custom={i} className="p-5 rounded-2xl border border-accent/40 bg-card text-center">
              <m.icon className="h-8 w-8 mx-auto text-accent mb-3" />
              <h3 className="font-semibold text-foreground">{m.name}</h3>
              <p className="text-xs text-muted-foreground mt-2 leading-relaxed">{m.note}</p>
              <p className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-emerald-600">Available in Workspace</p>
            </motion.div>
          ))}
        </div>
      </section>

      <section className="bg-secondary py-20 px-6">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-12">
            <span className="text-sm font-semibold text-accent uppercase tracking-wider">How Workspace works</span>
            <h2 className="text-3xl md:text-4xl font-bold text-foreground mt-2">Create, save and manage your work</h2>
          </div>
          <div className="grid md:grid-cols-3 gap-6">
            {pillars.map((p, i) => (
              <motion.div key={p.title} initial="hidden" whileInView="visible" viewport={{ once: true }} variants={fadeUp} custom={i} className="p-6 rounded-2xl border border-border bg-card">
                <p.icon className="h-8 w-8 text-accent mb-3" />
                <h3 className="font-semibold text-foreground mb-2">{p.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">{p.desc}</p>
              </motion.div>
            ))}
          </div>
          <div className="mt-8 flex items-start gap-3 rounded-xl border border-border bg-card p-5">
            <ShieldCheck className="h-5 w-5 shrink-0 text-accent mt-0.5" />
            <p className="text-sm leading-relaxed text-muted-foreground">
              Sign in through Workspace to access your productivity tools. Your saved work is scoped to your Workspace account; Dipa in the Solution Environment can identify you using that same signed-in account.
            </p>
          </div>
        </div>
      </section>

      <section className="py-20 px-6 bg-gradient-to-r from-primary to-primary/90 text-center">
        <h2 className="text-3xl md:text-4xl font-bold text-primary-foreground mb-4">Start creating in Workspace.</h2>
        <p className="text-primary-foreground/80 max-w-xl mx-auto mb-8">Create your Workspace account or sign in to continue working with your files.</p>
        <Link to={workspaceEntry} className="inline-flex items-center gap-2 px-8 py-3.5 rounded-lg bg-accent text-accent-foreground font-semibold hover:bg-accent/90 transition text-lg">
          Get Started <ArrowRight className="h-5 w-5" />
        </Link>
      </section>
    </div>
  );
};

export default WorkspacePage;
