export const SYSTEM_DATABASES = ['master', 'model', 'msdb', 'tempdb'] as const;

export const PRACTICE_DB_SEED = `
CREATE TABLE Departments (
    DeptID INT IDENTITY(1,1) PRIMARY KEY,
    DeptName NVARCHAR(60) NOT NULL UNIQUE,
    Location NVARCHAR(60) NOT NULL,
    Budget DECIMAL(12,2) NOT NULL DEFAULT 0
);

CREATE TABLE Employees (
    EmpID INT IDENTITY(1,1) PRIMARY KEY,
    FirstName NVARCHAR(40) NOT NULL,
    LastName NVARCHAR(40) NOT NULL,
    Email NVARCHAR(100) NOT NULL UNIQUE,
    JobTitle NVARCHAR(60) NOT NULL,
    DeptID INT NOT NULL REFERENCES Departments(DeptID),
    ManagerID INT NULL REFERENCES Employees(EmpID),
    Salary DECIMAL(10,2) NOT NULL,
    Bonus DECIMAL(10,2) NULL,
    HireDate DATE NOT NULL,
    IsActive BIT NOT NULL DEFAULT 1
);

CREATE TABLE Customers (
    CustomerID INT IDENTITY(1,1) PRIMARY KEY,
    CompanyName NVARCHAR(80) NOT NULL,
    ContactName NVARCHAR(60) NOT NULL,
    City NVARCHAR(50) NOT NULL,
    Country NVARCHAR(50) NOT NULL,
    Segment NVARCHAR(30) NOT NULL DEFAULT 'Standard',
    JoinedDate DATE NOT NULL
);

CREATE TABLE Products (
    ProductID INT IDENTITY(1,1) PRIMARY KEY,
    SKU NVARCHAR(20) NOT NULL UNIQUE,
    ProductName NVARCHAR(80) NOT NULL,
    Category NVARCHAR(40) NOT NULL,
    UnitPrice DECIMAL(10,2) NOT NULL,
    StockQty INT NOT NULL DEFAULT 0,
    Discontinued BIT NOT NULL DEFAULT 0
);

CREATE TABLE Orders (
    OrderID INT IDENTITY(1,1) PRIMARY KEY,
    CustomerID INT NOT NULL REFERENCES Customers(CustomerID),
    EmployeeID INT NOT NULL REFERENCES Employees(EmpID),
    OrderDate DATE NOT NULL,
    ShippedDate DATE NULL,
    Status NVARCHAR(20) NOT NULL DEFAULT 'Pending',
    TotalAmount DECIMAL(12,2) NOT NULL
);

CREATE TABLE OrderItems (
    OrderItemID INT IDENTITY(1,1) PRIMARY KEY,
    OrderID INT NOT NULL REFERENCES Orders(OrderID),
    ProductID INT NOT NULL REFERENCES Products(ProductID),
    Quantity INT NOT NULL,
    UnitPrice DECIMAL(10,2) NOT NULL,
    Discount DECIMAL(5,2) NOT NULL DEFAULT 0
);

CREATE INDEX IX_Employees_DeptID ON Employees(DeptID);
CREATE INDEX IX_Employees_Salary ON Employees(Salary);
CREATE INDEX IX_Orders_CustomerID ON Orders(CustomerID);
CREATE INDEX IX_Orders_OrderDate ON Orders(OrderDate);
CREATE INDEX IX_OrderItems_OrderID ON OrderItems(OrderID);
CREATE INDEX IX_Products_Category ON Products(Category);

INSERT INTO Departments (DeptName, Location, Budget) VALUES
    ('Engineering', 'Seattle', 1450000.00),
    ('Sales', 'Chicago', 980000.00),
    ('Finance', 'New York', 640000.00),
    ('Marketing', 'Austin', 520000.00),
    ('Human Resources', 'Seattle', 410000.00),
    ('Support', 'Denver', 390000.00);

INSERT INTO Employees (FirstName, LastName, Email, JobTitle, DeptID, ManagerID, Salary, Bonus, HireDate, IsActive) VALUES
    ('Aarav', 'Patel', 'aarav.patel@northwind.io', 'VP of Engineering', 1, NULL, 185000.00, 28000.00, '2019-03-15', 1),
    ('Maya', 'Lin', 'maya.lin@northwind.io', 'Staff Software Engineer', 1, 1, 152000.00, 15000.00, '2020-07-01', 1),
    ('Lucas', 'Bennett', 'lucas.bennett@northwind.io', 'Database Architect', 1, 1, 148000.00, 14000.00, '2020-11-12', 1),
    ('Priya', 'Sharma', 'priya.sharma@northwind.io', 'Senior Backend Engineer', 1, 2, 134000.00, 10000.00, '2021-04-20', 1),
    ('Noah', 'Martinez', 'noah.martinez@northwind.io', 'Software Engineer', 1, 2, 112000.00, NULL, '2023-01-09', 1),
    ('Elena', 'Kowalski', 'elena.kowalski@northwind.io', 'VP of Sales', 2, NULL, 175000.00, 35000.00, '2018-09-01', 1),
    ('Marcus', 'Reid', 'marcus.reid@northwind.io', 'Enterprise Account Exec', 2, 6, 128000.00, 22000.00, '2021-02-14', 1),
    ('Sofia', 'Rossi', 'sofia.rossi@northwind.io', 'Sales Representative', 2, 6, 94000.00, 12500.00, '2022-06-06', 1),
    ('Daniel', 'Kim', 'daniel.kim@northwind.io', 'Sales Representative', 2, 6, 89000.00, 9000.00, '2023-08-21', 1),
    ('Hannah', 'Brooks', 'hannah.brooks@northwind.io', 'Finance Director', 3, NULL, 162000.00, 20000.00, '2019-10-03', 1),
    ('Omar', 'Hassan', 'omar.hassan@northwind.io', 'Senior Financial Analyst', 3, 10, 118000.00, 8500.00, '2021-09-15', 1),
    ('Chloe', 'Nguyen', 'chloe.nguyen@northwind.io', 'Accountant', 3, 10, 86000.00, NULL, '2023-03-27', 1),
    ('Ethan', 'Carter', 'ethan.carter@northwind.io', 'Marketing Lead', 4, NULL, 138000.00, 12000.00, '2020-02-18', 1),
    ('Zoe', 'Adams', 'zoe.adams@northwind.io', 'Content Strategist', 4, 13, 92000.00, 5000.00, '2022-10-10', 1),
    ('Rohan', 'Desai', 'rohan.desai@northwind.io', 'HR Manager', 5, NULL, 124000.00, 7500.00, '2020-05-04', 1),
    ('Grace', 'Foster', 'grace.foster@northwind.io', 'Talent Specialist', 5, 15, 79000.00, NULL, '2024-01-15', 1),
    ('Liam', 'OConnor', 'liam.oconnor@northwind.io', 'Support Lead', 6, NULL, 105000.00, 6000.00, '2021-07-19', 1),
    ('Tessa', 'Wright', 'tessa.wright@northwind.io', 'Support Engineer', 6, 17, 74000.00, 2500.00, '2023-11-06', 0);

INSERT INTO Customers (CompanyName, ContactName, City, Country, Segment, JoinedDate) VALUES
    ('Apex Retail Group', 'Karen Bell', 'Seattle', 'USA', 'Enterprise', '2022-01-12'),
    ('Silverline Logistics', 'Tomasz Nowak', 'Warsaw', 'Poland', 'Enterprise', '2021-08-22'),
    ('Bayside Coffee Co.', 'Jamie Flores', 'San Diego', 'USA', 'SMB', '2023-02-14'),
    ('Maple Leaf Tech', 'Claire Tremblay', 'Toronto', 'Canada', 'Mid-Market', '2022-05-09'),
    ('Deccan Motors', 'Vikram Mehta', 'Mumbai', 'India', 'Enterprise', '2021-11-30'),
    ('Thames Media Ltd', 'Oliver Grant', 'London', 'UK', 'Mid-Market', '2022-09-18'),
    ('Redwood Health', 'Nina Alvarez', 'Portland', 'USA', 'Enterprise', '2020-06-25'),
    ('Harborview Supply', 'Benji Cho', 'Vancouver', 'Canada', 'SMB', '2023-07-11'),
    ('Alpine Outdoor Gear', 'Lukas Weber', 'Zurich', 'Switzerland', 'Mid-Market', '2022-12-03'),
    ('Suncrest Solar', 'Meera Nair', 'Bengaluru', 'India', 'Enterprise', '2023-04-17'),
    ('Nordic Interiors', 'Freja Lind', 'Stockholm', 'Sweden', 'SMB', '2024-01-29'),
    ('Metro Office Hub', 'David Park', 'Chicago', 'USA', 'Standard', '2024-03-08');

INSERT INTO Products (SKU, ProductName, Category, UnitPrice, StockQty, Discontinued) VALUES
    ('HW-1001', 'ProDock USB-C Hub', 'Hardware', 129.00, 140, 0),
    ('HW-1002', 'Mechanical Studio Keyboard', 'Hardware', 189.00, 62, 0),
    ('HW-1003', '4K IPS Reference Monitor', 'Hardware', 549.00, 28, 0),
    ('HW-1004', 'Ergonomic Vertical Mouse', 'Hardware', 79.00, 210, 0),
    ('HW-1005', 'NVMe Backup Drive 2TB', 'Hardware', 159.00, 85, 0),
    ('SW-2001', 'SQL Monitor Standard', 'Software', 499.00, 999, 0),
    ('SW-2002', 'DataSync Enterprise License', 'Software', 1299.00, 999, 0),
    ('SW-2003', 'CloudVault Backup Suite', 'Software', 349.00, 999, 0),
    ('SW-2004', 'ReportBuilder Pro', 'Software', 249.00, 999, 0),
    ('AC-3001', 'Braided Thunderbolt Cable', 'Accessories', 45.00, 320, 0),
    ('AC-3002', 'Aluminum Laptop Stand', 'Accessories', 69.00, 115, 0),
    ('AC-3003', 'Acoustic Desk Mat', 'Accessories', 39.00, 180, 0),
    ('AC-3004', 'Webcam Privacy Light', 'Accessories', 59.00, 14, 0),
    ('SV-4001', 'Legacy Migration Toolkit', 'Software', 799.00, 0, 1),
    ('HW-1006', 'Dual Monitor Arm', 'Hardware', 149.00, 44, 0);

INSERT INTO Orders (CustomerID, EmployeeID, OrderDate, ShippedDate, Status, TotalAmount) VALUES
    (1, 7, '2025-01-05', '2025-01-07', 'Delivered', 2195.00),
    (2, 7, '2025-01-12', '2025-01-15', 'Delivered', 3897.00),
    (3, 8, '2025-01-18', '2025-01-20', 'Delivered', 456.00),
    (4, 8, '2025-01-24', '2025-01-27', 'Delivered', 1647.00),
    (5, 7, '2025-02-02', '2025-02-05', 'Delivered', 5196.00),
    (6, 9, '2025-02-09', '2025-02-12', 'Delivered', 1188.00),
    (7, 7, '2025-02-14', '2025-02-17', 'Delivered', 2745.00),
    (8, 9, '2025-02-20', '2025-02-22', 'Delivered', 367.00),
    (9, 8, '2025-03-01', '2025-03-04', 'Delivered', 1746.00),
    (10, 7, '2025-03-07', '2025-03-10', 'Delivered', 4295.00),
    (1, 8, '2025-03-14', '2025-03-16', 'Delivered', 1098.00),
    (2, 7, '2025-03-21', '2025-03-24', 'Delivered', 2598.00),
    (3, 9, '2025-04-02', '2025-04-05', 'Delivered', 596.00),
    (4, 8, '2025-04-10', '2025-04-13', 'Shipped', 1846.00),
    (5, 7, '2025-04-18', '2025-04-21', 'Shipped', 3495.00),
    (6, 8, '2025-04-25', '2025-04-28', 'Shipped', 947.00),
    (7, 7, '2025-05-03', NULL, 'Processing', 4096.00),
    (8, 9, '2025-05-06', NULL, 'Processing', 627.00),
    (9, 8, '2025-05-11', NULL, 'Pending', 1398.00),
    (10, 7, '2025-05-14', NULL, 'Pending', 2847.00),
    (11, 9, '2025-05-16', NULL, 'Cancelled', 549.00),
    (1, 7, '2025-05-19', NULL, 'Processing', 1947.00),
    (5, 8, '2025-05-22', NULL, 'Pending', 2497.00),
    (12, 9, '2025-05-25', NULL, 'Pending', 715.00);

INSERT INTO OrderItems (OrderID, ProductID, Quantity, UnitPrice, Discount) VALUES
    (1, 3, 2, 549.00, 0), (1, 2, 3, 189.00, 0), (1, 1, 4, 129.00, 0),
    (2, 7, 2, 1299.00, 0), (2, 6, 2, 499.00, 0), (2, 10, 6, 45.00, 0),
    (3, 4, 3, 79.00, 0), (3, 11, 2, 69.00, 0), (3, 12, 2, 39.00, 0),
    (4, 3, 3, 549.00, 0),
    (5, 7, 3, 1299.00, 0), (5, 7, 1, 1299.00, 0),
    (6, 8, 2, 349.00, 0), (6, 9, 2, 249.00, 0),
    (7, 3, 5, 549.00, 0),
    (8, 1, 2, 129.00, 0), (8, 11, 1, 69.00, 0), (8, 12, 1, 39.00, 0),
    (9, 6, 3, 499.00, 0), (9, 9, 1, 249.00, 0),
    (10, 7, 3, 1299.00, 0), (10, 15, 2, 149.00, 0), (10, 10, 2, 45.00, 0),
    (11, 3, 2, 549.00, 0),
    (12, 7, 2, 1299.00, 0),
    (13, 15, 4, 149.00, 0),
    (14, 6, 2, 499.00, 0), (14, 8, 2, 349.00, 0), (14, 15, 1, 149.00, 0),
    (15, 6, 5, 499.00, 0), (15, 9, 4, 249.00, 0),
    (16, 8, 2, 349.00, 0), (16, 9, 1, 249.00, 0),
    (17, 7, 2, 1299.00, 0), (17, 6, 3, 499.00, 0),
    (18, 2, 2, 189.00, 0), (18, 9, 1, 249.00, 0),
    (19, 8, 4, 349.00, 0),
    (20, 6, 4, 499.00, 0), (20, 5, 4, 159.00, 0), (20, 11, 3, 69.00, 0),
    (21, 3, 1, 549.00, 0),
    (22, 6, 3, 499.00, 0), (22, 15, 3, 149.00, 0),
    (23, 7, 1, 1299.00, 0), (23, 6, 2, 499.00, 0), (23, 10, 4, 45.00, 0),
    (24, 5, 2, 159.00, 0), (24, 4, 3, 79.00, 0), (24, 13, 2, 59.00, 0);

CREATE VIEW vw_EmployeeDirectory AS
SELECT
    e.EmpID,
    e.FirstName || ' ' || e.LastName AS FullName,
    e.JobTitle,
    d.DeptName,
    d.Location,
    e.Salary,
    e.HireDate,
    e.IsActive
FROM Employees e
INNER JOIN Departments d ON e.DeptID = d.DeptID;

CREATE VIEW vw_OrderSummary AS
SELECT
    o.OrderID,
    o.OrderDate,
    c.CompanyName,
    c.Country,
    e.FirstName || ' ' || e.LastName AS SalesRep,
    o.Status,
    o.TotalAmount
FROM Orders o
INNER JOIN Customers c ON o.CustomerID = c.CustomerID
INNER JOIN Employees e ON o.EmployeeID = e.EmpID;

CREATE VIEW vw_CategorySales AS
SELECT
    p.Category,
    COUNT(DISTINCT oi.OrderID) AS OrderCount,
    SUM(oi.Quantity) AS UnitsSold,
    ROUND(SUM(oi.Quantity * oi.UnitPrice * (1 - oi.Discount)), 2) AS Revenue
FROM OrderItems oi
INNER JOIN Products p ON oi.ProductID = p.ProductID
GROUP BY p.Category;
`;

export const PRACTICE_DB_PROCS = [
  {
    name: 'usp_GetEmployeesByDept',
    schema: 'dbo',
    parameters: ['@DeptName'],
    body: `SELECT e.EmpID, e.FirstName, e.LastName, e.JobTitle, e.Salary, d.DeptName\nFROM Employees e\nINNER JOIN Departments d ON e.DeptID = d.DeptID\nWHERE d.DeptName = @DeptName\nORDER BY e.Salary DESC;`,
    createSql: `CREATE PROCEDURE dbo.usp_GetEmployeesByDept\n    @DeptName NVARCHAR(60)\nAS\nBEGIN\n    SELECT e.EmpID, e.FirstName, e.LastName, e.JobTitle, e.Salary, d.DeptName\n    FROM Employees e\n    INNER JOIN Departments d ON e.DeptID = d.DeptID\n    WHERE d.DeptName = @DeptName\n    ORDER BY e.Salary DESC;\nEND;`
  },
  {
    name: 'usp_GetCustomerOrders',
    schema: 'dbo',
    parameters: ['@Country'],
    body: `SELECT o.OrderID, c.CompanyName, c.Country, o.OrderDate, o.Status, o.TotalAmount\nFROM Orders o\nINNER JOIN Customers c ON o.CustomerID = c.CustomerID\nWHERE c.Country = @Country\nORDER BY o.OrderDate DESC;`,
    createSql: `CREATE PROCEDURE dbo.usp_GetCustomerOrders\n    @Country NVARCHAR(50)\nAS\nBEGIN\n    SELECT o.OrderID, c.CompanyName, c.Country, o.OrderDate, o.Status, o.TotalAmount\n    FROM Orders o\n    INNER JOIN Customers c ON o.CustomerID = c.CustomerID\n    WHERE c.Country = @Country\n    ORDER BY o.OrderDate DESC;\nEND;`
  }
];

export const UNIVERSITY_DB_SEED = `
CREATE TABLE Instructors (
    InstructorID INT IDENTITY(1,1) PRIMARY KEY,
    FullName NVARCHAR(80) NOT NULL,
    Department NVARCHAR(60) NOT NULL,
    Email NVARCHAR(100) NOT NULL UNIQUE
);

CREATE TABLE Courses (
    CourseID INT IDENTITY(1,1) PRIMARY KEY,
    CourseCode NVARCHAR(16) NOT NULL UNIQUE,
    Title NVARCHAR(80) NOT NULL,
    Credits INT NOT NULL,
    Department NVARCHAR(60) NOT NULL,
    InstructorID INT NOT NULL REFERENCES Instructors(InstructorID)
);

CREATE TABLE Students (
    StudentID INT IDENTITY(1,1) PRIMARY KEY,
    FirstName NVARCHAR(40) NOT NULL,
    LastName NVARCHAR(40) NOT NULL,
    Major NVARCHAR(60) NOT NULL,
    EnrollmentYear INT NOT NULL,
    GPA DECIMAL(3,2) NOT NULL
);

CREATE TABLE Enrollments (
    EnrollmentID INT IDENTITY(1,1) PRIMARY KEY,
    StudentID INT NOT NULL REFERENCES Students(StudentID),
    CourseID INT NOT NULL REFERENCES Courses(CourseID),
    Semester NVARCHAR(20) NOT NULL,
    Score DECIMAL(5,2) NOT NULL,
    LetterGrade NVARCHAR(2) NOT NULL
);

INSERT INTO Instructors (FullName, Department, Email) VALUES
    ('Dr. Arvind Rao', 'Computer Science', 'arao@univ.edu'),
    ('Prof. Claire Bennett', 'Computer Science', 'cbennett@univ.edu'),
    ('Dr. Samuel Ortiz', 'Data Science', 'sortiz@univ.edu'),
    ('Dr. Hannah Sato', 'Mathematics', 'hsato@univ.edu'),
    ('Prof. Martin Lindholm', 'Business Analytics', 'mlindholm@univ.edu');

INSERT INTO Courses (CourseCode, Title, Credits, Department, InstructorID) VALUES
    ('CS101', 'Introduction to Databases', 4, 'Computer Science', 1),
    ('CS204', 'Advanced SQL & Query Tuning', 3, 'Computer Science', 1),
    ('CS210', 'Data Structures & Algorithms', 4, 'Computer Science', 2),
    ('DS150', 'Applied Statistics', 3, 'Data Science', 3),
    ('DS240', 'Data Warehousing', 3, 'Data Science', 3),
    ('MA120', 'Linear Algebra', 4, 'Mathematics', 4),
    ('BA205', 'Business Intelligence', 3, 'Business Analytics', 5);

INSERT INTO Students (FirstName, LastName, Major, EnrollmentYear, GPA) VALUES
    ('Riya', 'Verma', 'Computer Science', 2023, 3.88),
    ('Ethan', 'Walker', 'Data Science', 2023, 3.62),
    ('Sora', 'Takahashi', 'Computer Science', 2022, 3.94),
    ('Mateo', 'Silva', 'Business Analytics', 2024, 3.41),
    ('Aisha', 'Khan', 'Data Science', 2022, 3.79),
    ('Oliver', 'Hughes', 'Mathematics', 2023, 3.55),
    ('Chloe', 'Patel', 'Computer Science', 2024, 3.72),
    ('Noah', 'Fischer', 'Business Analytics', 2023, 3.28),
    ('Zara', 'Al-Mansoor', 'Data Science', 2022, 3.91),
    ('Ben', 'Cooper', 'Mathematics', 2024, 3.48);

INSERT INTO Enrollments (StudentID, CourseID, Semester, Score, LetterGrade) VALUES
    (1, 1, 'Fall 2024', 94.5, 'A'), (1, 2, 'Spring 2025', 91.0, 'A'), (1, 3, 'Spring 2025', 88.5, 'B+'),
    (2, 1, 'Fall 2024', 86.0, 'B+'), (2, 4, 'Fall 2024', 90.0, 'A-'), (2, 5, 'Spring 2025', 84.5, 'B'),
    (3, 1, 'Fall 2024', 97.0, 'A+'), (3, 2, 'Spring 2025', 95.5, 'A'), (3, 6, 'Fall 2024', 92.0, 'A'),
    (4, 1, 'Fall 2024', 79.0, 'C+'), (4, 7, 'Spring 2025', 85.0, 'B'),
    (5, 4, 'Fall 2024', 93.0, 'A'), (5, 5, 'Spring 2025', 89.5, 'B+'), (5, 2, 'Spring 2025', 91.5, 'A-'),
    (6, 6, 'Fall 2024', 88.0, 'B+'), (6, 4, 'Spring 2025', 82.0, 'B-'),
    (7, 1, 'Fall 2024', 90.5, 'A-'), (7, 3, 'Spring 2025', 87.0, 'B+'),
    (8, 7, 'Fall 2024', 76.5, 'C+'), (8, 1, 'Spring 2025', 81.0, 'B-'),
    (9, 4, 'Fall 2024', 96.0, 'A+'), (9, 5, 'Spring 2025', 94.0, 'A'), (9, 2, 'Spring 2025', 92.5, 'A'),
    (10, 6, 'Fall 2024', 84.0, 'B'), (10, 4, 'Spring 2025', 80.5, 'B-');

CREATE VIEW vw_StudentTranscript AS
SELECT
    s.StudentID,
    s.FirstName || ' ' || s.LastName AS StudentName,
    s.Major,
    c.CourseCode,
    c.Title AS CourseTitle,
    e.Semester,
    e.Score,
    e.LetterGrade
FROM Enrollments e
INNER JOIN Students s ON e.StudentID = s.StudentID
INNER JOIN Courses c ON e.CourseID = c.CourseID;
`;

export const INITIAL_WELCOME_SQL = `-- Welcome to SQL Server Management Studio 22 (Browser Engine)
-- Press F5 or Ctrl+E (or click Execute) to run the query or highlighted selection.
-- Use GO between batches, USE [DatabaseName], DECLARE @var, TOP N, JOIN, CTE, etc.

USE PracticeDB;
GO

SELECT TOP 10
    e.EmpID,
    e.FirstName + ' ' + e.LastName AS FullName,
    d.DeptName,
    e.JobTitle,
    e.Salary,
    ISNULL(e.Bonus, 0) AS Bonus,
    e.Salary + ISNULL(e.Bonus, 0) AS TotalComp,
    e.HireDate
FROM dbo.Employees e
INNER JOIN dbo.Departments d ON e.DeptID = d.DeptID
ORDER BY TotalComp DESC;

-- Try running a second result set in the same batch!
SELECT
    d.DeptName,
    COUNT(e.EmpID) AS EmployeeCount,
    ROUND(AVG(e.Salary), 2) AS AvgSalary,
    MAX(e.Salary) AS MaxSalary
FROM dbo.Departments d
LEFT JOIN dbo.Employees e ON d.DeptID = e.DeptID
GROUP BY d.DeptName
ORDER BY AvgSalary DESC;
`;
