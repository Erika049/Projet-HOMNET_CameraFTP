import { Container, Stack, Text, Title } from "@mantine/core";
import { Link, Route, Routes } from "react-router-dom";

function HomePage() {
  return <Text>Bienvenue dans le portail Camera FTP.</Text>;
}

export function App() {
  return (
    <Container size="sm" py="xl">
      <Stack gap="md">
        <Title order={1}>Camera FTP</Title>
        <Text c="dimmed">Squelette du portail client et de la console d'administration.</Text>
        <Link to="/">Accueil</Link>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="*" element={<Text>Page introuvable.</Text>} />
        </Routes>
      </Stack>
    </Container>
  );
}
