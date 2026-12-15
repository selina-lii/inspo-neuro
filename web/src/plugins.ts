// Every module symlinked into web/plugins registers itself on import; main.tsx imports this first.
import.meta.glob("../plugins/*/index.ts", { eager: true });
