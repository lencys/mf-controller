const paths = {
    logo: 'M12 3 2 8l10 5 10-5z M2 12l10 5 10-5 M2 16l10 5 10-5',
    star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9L7.5 14 3 9.6l6.2-.9z',
    branch: 'M6 3v12m0 0a3 3 0 1 1 0 6 3 3 0 0 1 0-6Zm12-6a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm0 0q0 7-9 9',
    cloud: 'M6 17a4.5 4.5 0 0 1-.7-8.94A7 7 0 0 1 18.7 9 4 4 0 0 1 19 17h-1m-6-6v10m-3-3 3 3 3-3',
    launch: 'm13 2-9 12h7l-1 8 10-13h-8z',
    folder: 'M2 6a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 10h20',
    profiles: 'M3 7h6l2 2h10v11H3zM6 4h6l2 2h5',
    map: 'M9 3H8a2 2 0 0 0-2 2v4a3 3 0 0 1-3 3 3 3 0 0 1 3 3v4a2 2 0 0 0 2 2h1m6-18h1a2 2 0 0 1 2 2v4a3 3 0 0 0 3 3 3 3 0 0 0-3 3v4a2 2 0 0 1-2 2h-1',
    copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
    x: 'm6 6 12 12M6 18 18 6',
    minus: 'M5 12h14',
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
    play: 'M6 4v16l13-8z',
    stop: 'M5 5h14v14H5z',
    restart: 'M3 11a9 9 0 1 1 2 7M3 5v6h6',
    check: 'm4 12 5 5L20 6',
    report: 'M5 3h10l4 4v14H5zM9 10h3M9 14h6M9 17h4',
    chevron: 'm6 9 6 6 6-6',
    arrow: 'M4 12h16m-7-7 7 7-7 7',
    update: 'M19 5 5 19M5 8v11h11',
    reload: 'M4 10a8 8 0 0 1 14-3l2 3m0-5v5h-5m5 4a8 8 0 0 1-14 3l-2-3m0 5v-5h5',
    settings: 'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
    trash: 'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15m-9 4v7m4-7v7',
    key: 'M21 7a5 5 0 1 1-10 0 5 5 0 1 1 10 0Zm-9 4L3 20m2-2 3 3m0-6 2 2',
    moon: 'M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z',
    sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
    system: 'M3 4h18v13H3zM12 17v3m-5 0h10',
    grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'
};

export type IconName = keyof typeof paths;

export function icon(name: IconName): string {
    return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + paths[name] + '"/></svg>';
}
