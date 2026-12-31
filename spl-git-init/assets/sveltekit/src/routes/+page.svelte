<script lang="ts">
	const project = "{{PROJECT_NAME}}";
</script>

<svelte:head>
	<title>{project}</title>
</svelte:head>

<h1 class="text-3xl font-semibold tracking-tight">{project}</h1>

<p class="mt-4 text-[hsl(var(--muted-foreground))]">
	Scaffolded by spl-git-init. Replace this page, then delete this paragraph.
</p>

<ul class="mt-8 space-y-2 text-sm">
	<li>Read <code>CLAUDE.md</code> for the conventions that apply here.</li>
	<li>Read <code>docs/tech-stack.md</code> for the stack and any deviations.</li>
	<li>Record architectural calls in <code>docs/DECISIONS.md</code>.</li>
</ul>
