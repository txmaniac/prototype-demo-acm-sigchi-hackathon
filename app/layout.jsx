import '../styles.css';

export const metadata = {
  title: 'Prawns Koliwada',
  description: 'A focused, context-aware conversational workspace.'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className="drawer-preboot" suppressHydrationWarning>
      <head>
        <meta name="theme-color" content="#f7f7f5" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Onest:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="drawer-restoring" suppressHydrationWarning>{children}</body>
    </html>
  );
}
