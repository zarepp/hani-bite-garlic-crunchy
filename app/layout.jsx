import '@fontsource-variable/baloo-2';
import '@fontsource-variable/dm-sans';
import '../styles.css';

export const metadata = {
  title: 'Garlic Crunch yang Sedap',
};

export const viewport = {
  themeColor: '#20362c',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ms">
      <body>{children}</body>
    </html>
  );
}
