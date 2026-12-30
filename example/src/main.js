for (const name of document.querySelectorAll('dt')) {
    const target = name.nextElementSibling;
    const moduleName = name.textContent;
    try {
        const { source } = await import(/* @vite-ignore */ moduleName);
        target.textContent = source;
        target.classList.toggle('local', new URL(source).pathname.startsWith('/local/'));
    } catch (error) {
        target.textContent = error.message;
    }
}
