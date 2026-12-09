import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from "react-native";
import { api } from "../lib/api";
import { getSession, normalizeServerUrl, saveLogin, saveServerUrl } from "../lib/session";
import { Button, Field, Message } from "../components/ui";
import { colors } from "../theme";

export function LoginScreen({ notice, onLoggedIn }: { notice: string | null; onLoggedIn: () => void }) {
  const [server, setServer] = useState(getSession().serverUrl);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function login() {
    const url = normalizeServerUrl(server);
    if (!url || !pin) return;
    setBusy(true);
    setError(null);
    try {
      await saveServerUrl(url);
      setServer(url);
      const { token, user } = await api.login(pin);
      await saveLogin(token, user);
      onLoggedIn();
    } catch (e) {
      setError((e as Error).message);
      setPin("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Comandero</Text>
        <Text style={styles.subtitle}>Toma comandas y cobra en la mesa</Text>
        {notice && !error && <Message kind="info">{notice}</Message>}
        <Field
          label="Dirección del TPV (la muestra el PC del TPV)"
          value={server}
          onChangeText={setServer}
          placeholder="192.168.1.10:4000"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={Platform.OS === "ios" ? "url" : "default"}
        />
        <Field
          label="PIN"
          value={pin}
          onChangeText={(t) => setPin(t.replace(/\D/g, ""))}
          secureTextEntry
          keyboardType="number-pad"
          maxLength={8}
          onSubmitEditing={login}
          returnKeyType="go"
        />
        {error && <Message kind="error">{error}</Message>}
        <Button title="Entrar" onPress={login} busy={busy} disabled={!server.trim() || !pin} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: "center", padding: 24, maxWidth: 480, width: "100%", alignSelf: "center" },
  title: { color: colors.text, fontSize: 28, fontWeight: "700" },
  subtitle: { color: colors.muted, fontSize: 15, marginTop: 4, marginBottom: 24 },
});
