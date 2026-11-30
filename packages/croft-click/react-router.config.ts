import type { Config } from "@react-router/dev/config";
import { vercelPreset } from "@vercel/react-router/vite";

export default {
	appDirectory: "app",
	// Prerender the directory so it ships as HTML (SEO and social previews).
	ssr: true,
	prerender: ["/"],
	presets: [vercelPreset()],
} satisfies Config;
