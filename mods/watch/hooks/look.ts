// How things sit on the page: soft fills in place of lines, so cards read as surfaces and rows light up under the pointer.
// A border takes a whole row above and below on the desktop: only cards have one; a row or a pill is a fill alone.
// Grey at low strength over whatever the theme paints, so one set reads on light and dark alike.

// A card on the page.
export const SURFACE = { borderStyle: 'round', borderColor: '#8080801f', backgroundColor: '#8080800c' } as const
// A card in a card: a log, Claude's view, a changed file.
export const INSET = { borderStyle: 'round', borderColor: '#80808017', backgroundColor: '#80808010' } as const
// A row that lights under the pointer.
export const ROW = { paddingX: 'xs' } as const
export const LIT = '#8080801f'
// Columns of the pane's body. From WIDE the details lie beside the list, from ROOMY the navigation beside both.
export const WIDE = 84
export const ROOMY = 124
