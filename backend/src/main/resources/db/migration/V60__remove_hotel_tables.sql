-- RESTRICT prevents dropping unrelated tables with references to hotel data.
DROP TABLE IF EXISTS
  hotel_order_line_recipe_ingredients, hotel_kitchen_preparations,
  hotel_order_lines, hotel_orders, hotel_payments, hotel_bookings,
  hotel_recipe_ingredients, hotel_recipes, hotel_menu_items,
  hotel_stock_movements, hotel_items, hotel_rooms, hotel_waiter_exclusions,
  hotel_waiters, hotel_receipt_settings, hotel_commands, hotel_expenses,
  hotel_assets RESTRICT;
DROP SEQUENCE IF EXISTS hotel_receipt_number_seq;
