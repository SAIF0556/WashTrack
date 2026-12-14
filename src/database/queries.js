import { getDB } from './db';
import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';

// -- CUSTOMERS --

export const searchCustomers = async (query) => {
  const db = getDB();
  const results = await db.getAllAsync(
    `SELECT * FROM customers WHERE name LIKE ? ORDER BY name ASC LIMIT 10`,
    [`%${query}%`]
  );
  return results;
};

export const getCustomerById = async (id) => {
  const db = getDB();
  const result = await db.getFirstAsync(
    `SELECT * FROM customers WHERE id = ?`,
    [id]
  );
  return result;
};

export const createCustomer = async (name, identification, phoneNumber) => {
  const db = getDB();
  const id = uuidv4();
  await db.runAsync(
    `INSERT INTO customers (id, name, identification, phone_number) VALUES (?, ?, ?, ?)`,
    [id, name, identification || null, phoneNumber || null]
  );
  return { id, name, identification, phoneNumber };
};

// -- LAUNDRY ORDERS --

export const createLaundryOrder = async (orderData) => {
  const db = getDB();
  const id = uuidv4();
  
  await db.runAsync(
    `INSERT INTO laundry_orders (
      id, customer_id, uppers_count, lowers_count, bedsheets_count, jackets_count,
      total_clothes, total_amount, return_date, returned
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      orderData.customerId,
      orderData.uppersCount,
      orderData.lowersCount,
      orderData.bedsheetsCount,
      orderData.jacketsCount,
      orderData.totalClothes,
      orderData.totalAmount,
      orderData.returnDate,
      0 // Not returned by default
    ]
  );
  return id;
};

export const getActiveLaundryOrders = async () => {
  const db = getDB();
  // Fetch nearest return date first
  const results = await db.getAllAsync(
    `SELECT o.*, c.name as customer_name 
     FROM laundry_orders o
     JOIN customers c ON o.customer_id = c.id
     ORDER BY o.return_date ASC`
  );
  return results;
};

export const getLaundryOrderById = async (id) => {
  const db = getDB();
  const result = await db.getFirstAsync(
    `SELECT o.*, c.name as customer_name, c.identification, c.phone_number 
     FROM laundry_orders o
     JOIN customers c ON o.customer_id = c.id
     WHERE o.id = ?`,
    [id]
  );
  return result;
};

export const updateLaundryOrderStatus = async (id, returned) => {
  const db = getDB();
  await db.runAsync(
    `UPDATE laundry_orders SET returned = ? WHERE id = ?`,
    [returned ? 1 : 0, id]
  );
};
