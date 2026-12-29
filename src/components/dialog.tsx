import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useAppearance } from '@/hooks/appearance';

type Choice = { label: string; run: () => void; selected?: boolean };
type Dialog = { title: string; initial?: string; submit?: (value: string) => void; choices?: Choice[] };
export function useDialog() {
  const { colors: c } = useAppearance();
  const [dialog, setDialog] = useState<Dialog>();
  const [value, setValue] = useState('');
  const close = () => setDialog(undefined);
  function open(next: Dialog) {
    setValue(next.initial ?? '');
    setDialog(next);
  }
  function run(action: () => void) {
    try {
      close();
      action();
    } catch (error) {
      Alert.alert('Unable to complete action', String(error));
    }
  }
  const button = (label: string, action: () => void) => (
    <Pressable key={label} onPress={() => run(action)} style={{ paddingVertical: 14 }}>
      <Text style={{ color: c.accent, fontSize: 17 }}>{label}</Text>
    </Pressable>
  );
  const modal = dialog && (
    <Modal transparent visible onRequestClose={close} animationType="fade">
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: '#0006', padding: 24 }}>
        <View style={{ backgroundColor: c.elevated, borderRadius: 16, padding: 20, maxHeight: '85%' }}>
          <Text style={{ color: c.text, fontSize: 19, fontWeight: '600' }}>{dialog.title}</Text>
          {dialog.submit && (
            <TextInput
              autoFocus
              value={value}
              onChangeText={setValue}
              style={{ color: c.text, fontSize: 17, paddingVertical: 16 }}
              onSubmitEditing={() => run(() => dialog.submit!(value))}
            />
          )}
          <ScrollView keyboardShouldPersistTaps="handled">
            {dialog.choices?.map((option, index) => (
              <Pressable key={index} onPress={() => run(option.run)} style={{ paddingVertical: 14 }}>
                <Text style={{ color: c.text, fontSize: 17 }}>
                  {option.selected ? '✓ ' : ''}
                  {option.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          {dialog.submit && button('Save', () => dialog.submit!(value))}
          {button('Cancel', close)}
        </View>
      </View>
    </Modal>
  );
  return { open, modal };
}
