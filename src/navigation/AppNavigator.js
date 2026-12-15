import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme';
import { useAuth } from '../context/AuthContext';

import LoginScreen from '../screens/LoginScreen';
import DashboardScreen from '../screens/DashboardScreen';
import CalendarScreen from '../screens/CalendarScreen';
import HisabScreen from '../screens/HisabScreen';
import ExpensesScreen from '../screens/ExpensesScreen';
import AnalyticsScreen from '../screens/AnalyticsScreen';
import NewOrderScreen from '../screens/NewOrderScreen';
import OrderDetailScreen from '../screens/OrderDetailScreen';
import ShopSettingsScreen from '../screens/ShopSettingsScreen';
import DropoffApprovalsScreen from '../screens/DropoffApprovalsScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerStyle: { backgroundColor: colors.primary },
        headerTintColor: '#FFFFFF',
        headerTitleStyle: { fontWeight: 'bold' },
        tabBarShowLabel: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          height: 60,
          paddingTop: 6,
        },
        tabBarItemStyle: {
          justifyContent: 'center',
          alignItems: 'center',
        },
        tabBarIcon: ({ focused, color }) => {
          const icons = {
            Orders: focused ? 'shirt' : 'shirt-outline',
            Calendar: focused ? 'calendar' : 'calendar-outline',
            Hisab: focused ? 'wallet' : 'wallet-outline',
            Expenses: focused ? 'receipt' : 'receipt-outline',
            Analytics: focused ? 'bar-chart' : 'bar-chart-outline',
          };
          return <Ionicons name={icons[route.name] || 'ellipse-outline'} size={24} color={color} />;
        },
      })}
    >
      <Tab.Screen
        name="Orders"
        component={DashboardScreen}
        options={{ title: 'WashTrack', tabBarAccessibilityLabel: 'Orders' }}
      />
      <Tab.Screen
        name="Calendar"
        component={CalendarScreen}
        options={{ title: 'Schedule Calendar', tabBarAccessibilityLabel: 'Calendar' }}
      />
      <Tab.Screen
        name="Hisab"
        component={HisabScreen}
        options={{ title: 'Hisab (Ledger)', tabBarAccessibilityLabel: 'Hisab' }}
      />
      <Tab.Screen
        name="Expenses"
        component={ExpensesScreen}
        options={{ title: 'Expenses', tabBarAccessibilityLabel: 'Expenses' }}
      />
      <Tab.Screen
        name="Analytics"
        component={AnalyticsScreen}
        options={{ title: 'Analytics', tabBarAccessibilityLabel: 'Analytics' }}
      />
    </Tab.Navigator>
  );
}

export default function AppNavigator() {
  const { isAuthenticated } = useAuth();

  return (
    <NavigationContainer>
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: colors.primary },
          headerTintColor: '#FFFFFF',
          headerTitleStyle: { fontWeight: 'bold' },
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        {!isAuthenticated ? (
          <Stack.Screen
            name="Login"
            component={LoginScreen}
            options={{ headerShown: false }}
          />
        ) : (
          <>
            <Stack.Screen
              name="MainTabs"
              component={MainTabs}
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="NewOrder"
              component={NewOrderScreen}
              options={{ title: 'New Laundry Entry' }}
            />
            <Stack.Screen
              name="OrderDetail"
              component={OrderDetailScreen}
              options={{ title: 'Order Details' }}
            />
            <Stack.Screen
              name="ShopSettings"
              component={ShopSettingsScreen}
              options={{ title: 'Shop, Sync & QR' }}
            />
            <Stack.Screen
              name="DropoffApprovals"
              component={DropoffApprovalsScreen}
              options={{ title: 'QR Drop-Off Approvals' }}
            />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
