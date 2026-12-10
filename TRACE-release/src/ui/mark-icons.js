// Keep the approved symbols available even when the standalone preview is opened from disk.
document.body.insertAdjacentHTML("afterbegin", `
<svg class="mark-definitions" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <symbol id="trace-mark-check" viewBox="0 0 24 24">
        <path fill="var(--mark-edge, #092434)" d="M19 2h2v1h-2zM17 3h6v1h-6zM16 4h7v1h-7zM15 5h9v1h-9zM14 6h10v1h-10zM13 7h10v1h-10zM3 8h2v1h-2zM12 8h11v1h-11zM1 9h6v1h-6zM11 9h11v1h-11zM1 10h7v1h-7zM10 10h11v1h-11zM0 11h20v1h-20zM0 12h19v1h-19zM1 13h17v1h-17zM1 14h16v1h-16zM2 15h14v1h-14zM3 16h12v1h-12zM4 17h10v1h-10zM5 18h8v1h-8zM6 19h6v1h-6zM8 20h2v1h-2z"/>
        <path fill="var(--mark-face, #F0E4C8)" d="M18 4h4v1h-4zM17 5h5v1h-5zM16 6h6v1h-6zM15 7h7v1h-7zM14 8h7v1h-7zM13 9h7v1h-7zM2 10h4v1h-4zM12 10h7v1h-7zM2 11h5v1h-5zM11 11h7v1h-7zM2 12h6v1h-6zM10 12h7v1h-7zM2 13h14v1h-14zM3 14h12v1h-12zM4 15h10v1h-10zM5 16h8v1h-8zM6 17h6v1h-6zM7 18h4v1h-4z"/>
        <path fill="var(--mark-shade, #819BAA)" d="M21 7h1v1h-1zM20 8h1v1h-1zM19 9h1v1h-1zM18 10h1v1h-1zM17 11h1v1h-1zM16 12h1v1h-1zM2 13h1v1h-1zM15 13h1v1h-1zM3 14h1v1h-1zM14 14h1v1h-1zM4 15h1v1h-1zM13 15h1v1h-1zM5 16h1v1h-1zM12 16h1v1h-1zM6 17h1v1h-1zM11 17h1v1h-1zM7 18h4v1h-4z"/>
      </symbol>
      <symbol id="trace-mark-cross" viewBox="0 0 24 24">
        <path fill="var(--mark-edge, #092434)" d="M4 1h2v1h-2zM18 1h2v1h-2zM2 2h6v1h-6zM16 2h6v1h-6zM2 3h7v1h-7zM15 3h7v1h-7zM1 4h9v1h-9zM14 4h9v1h-9zM1 5h10v1h-10zM13 5h10v1h-10zM2 6h20v1h-20zM2 7h20v1h-20zM3 8h18v1h-18zM4 9h16v1h-16zM5 10h14v1h-14zM6 11h12v1h-12zM6 12h12v1h-12zM5 13h14v1h-14zM4 14h16v1h-16zM3 15h18v1h-18zM2 16h20v1h-20zM2 17h20v1h-20zM1 18h10v1h-10zM13 18h10v1h-10zM1 19h9v1h-9zM14 19h9v1h-9zM2 20h7v1h-7zM15 20h7v1h-7zM2 21h6v1h-6zM16 21h6v1h-6zM4 22h2v1h-2zM18 22h2v1h-2z"/>
        <path fill="var(--mark-face, #F0E4C8)" d="M3 3h4v1h-4zM17 3h4v1h-4zM3 4h5v1h-5zM16 4h5v1h-5zM3 5h6v1h-6zM15 5h6v1h-6zM3 6h7v1h-7zM14 6h7v1h-7zM4 7h7v1h-7zM13 7h7v1h-7zM5 8h14v1h-14zM6 9h12v1h-12zM7 10h10v1h-10zM8 11h8v1h-8zM8 12h8v1h-8zM7 13h10v1h-10zM6 14h12v1h-12zM5 15h14v1h-14zM4 16h7v1h-7zM13 16h7v1h-7zM3 17h7v1h-7zM14 17h7v1h-7zM3 18h6v1h-6zM15 18h6v1h-6zM3 19h5v1h-5zM16 19h5v1h-5zM3 20h4v1h-4zM17 20h4v1h-4z"/>
        <path fill="var(--mark-shade, #819BAA)" d="M3 6h1v1h-1zM20 6h1v1h-1zM4 7h1v1h-1zM19 7h1v1h-1zM5 8h1v1h-1zM18 8h1v1h-1zM6 9h1v1h-1zM17 9h1v1h-1zM7 10h1v1h-1zM16 10h1v1h-1zM11 15h2v1h-2zM10 16h1v1h-1zM13 16h1v1h-1zM9 17h1v1h-1zM14 17h1v1h-1zM8 18h1v1h-1zM15 18h1v1h-1zM7 19h1v1h-1zM16 19h1v1h-1zM3 20h4v1h-4zM17 20h4v1h-4z"/>
      </symbol>
    </defs>
  </svg>
`);
