import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AlertCircle, Eye, EyeOff, Lock, Mail } from 'lucide-react-native';
import { supabase } from '../services/supabaseClient';
import { useTheme } from '../theme/ThemeContext';
import { ThemeColors } from '../theme/colors';
import { FONTS, SPACING } from '../constants/theme';

export const LoginScreen: React.FC = () => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSignIn = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage('Please enter both your email and password.');
      return;
    }

    if (!supabase) {
      setErrorMessage('Supabase is not configured on this device.');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (error) {
        setErrorMessage(error.message || 'Invalid email or password.');
      }
    } catch (err: any) {
      setErrorMessage(
        err?.message || 'Unable to sign in right now. Check your internet connection.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom', 'left', 'right']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.card}>
            <View style={styles.brandBlock}>
              <Image
                source={require('../../assets/logo.png')}
                style={styles.logo}
                resizeMode="contain"
              />
              <Text style={styles.title}>Kōji POS</Text>
              <Text style={styles.subtitle}>Staff Sign In</Text>
            </View>

            {errorMessage && (
              <View style={styles.errorBanner}>
                <AlertCircle size={15} color={colors.danger} strokeWidth={2.2} />
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            )}

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Email</Text>
              <View style={styles.inputRow}>
                <Mail size={16} color={colors.textSecondary} strokeWidth={2.1} />
                <TextInput
                  style={styles.input}
                  placeholder="staff@koji.com"
                  placeholderTextColor={colors.textSecondary}
                  value={email}
                  onChangeText={(text) => {
                    setEmail(text);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  returnKeyType="next"
                  editable={!isSubmitting}
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Password</Text>
              <View style={styles.inputRow}>
                <Lock size={16} color={colors.textSecondary} strokeWidth={2.1} />
                <TextInput
                  style={styles.input}
                  placeholder="Enter password"
                  placeholderTextColor={colors.textSecondary}
                  value={password}
                  onChangeText={(text) => {
                    setPassword(text);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="password"
                  returnKeyType="done"
                  onSubmitEditing={handleSignIn}
                  editable={!isSubmitting}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword((prev) => !prev)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff size={17} color={colors.textSecondary} strokeWidth={2.1} />
                  ) : (
                    <Eye size={17} color={colors.textSecondary} strokeWidth={2.1} />
                  )}
                </TouchableOpacity>
              </View>
            </View>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={handleSignIn}
              disabled={isSubmitting}
              style={[styles.signInBtn, isSubmitting && styles.btnDisabled]}
              accessibilityRole="button"
              accessibilityLabel="Sign In"
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <Text style={styles.signInBtnText}>Sign In</Text>
              )}
            </TouchableOpacity>

            <Text style={styles.footerNote}>
              Session stays saved locally so the POS keeps working offline.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    safeArea: {
      flex: 1,
      backgroundColor: colors.background,
    },
    flex: {
      flex: 1,
    },
    scrollContent: {
      flexGrow: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: SPACING.xl,
    },
    card: {
      width: '100%',
      maxWidth: 420,
      backgroundColor: colors.surface,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.border,
      padding: SPACING.xxl,
      gap: SPACING.md,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.08,
      shadowRadius: 12,
      elevation: 3,
    },
    brandBlock: {
      alignItems: 'center',
      marginBottom: SPACING.xs,
    },
    logo: {
      width: 64,
      height: 64,
      borderRadius: 14,
      marginBottom: SPACING.sm,
    },
    title: {
      fontSize: 22,
      color: colors.textPrimary,
      ...FONTS.heavy,
    },
    subtitle: {
      fontSize: 13.5,
      color: colors.textSecondary,
      ...FONTS.medium,
      marginTop: 2,
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: colors.dangerBg,
      borderColor: colors.danger,
      borderWidth: 1,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    errorText: {
      flex: 1,
      fontSize: 12.5,
      color: colors.danger,
      ...FONTS.semibold,
      lineHeight: 17,
    },
    fieldGroup: {
      gap: 6,
    },
    label: {
      fontSize: 12.5,
      color: colors.textPrimary,
      ...FONTS.bold,
    },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: colors.inputBg,
      borderRadius: 12,
      borderWidth: 1.2,
      borderColor: colors.border,
      paddingHorizontal: 12,
      height: 46,
    },
    input: {
      flex: 1,
      fontSize: 14,
      color: colors.textPrimary,
      ...FONTS.medium,
      paddingVertical: 0,
    },
    signInBtn: {
      height: 48,
      borderRadius: 12,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: SPACING.xs,
    },
    signInBtnText: {
      fontSize: 15,
      color: colors.onPrimary,
      ...FONTS.bold,
    },
    btnDisabled: {
      opacity: 0.6,
    },
    footerNote: {
      fontSize: 11.5,
      color: colors.textSecondary,
      ...FONTS.regular,
      textAlign: 'center',
      marginTop: 2,
    },
  });
