import { QueryLibraryItem } from '../types/sql';

export const QUERY_LIBRARY: QueryLibraryItem[] = [
  {
    id: 'basic-select-top',
    category: 'Basics',
    title: 'SELECT TOP & Calculated Columns',
    difficulty: 'Beginner',
    database: 'PracticeDB',
    description: 'Select top 10 highest-paid employees with ISNULL and calculated total compensation.',
    sql: `-- Basic SELECT TOP with ISNULL and arithmetic
SELECT TOP 10
    EmpID,
    FirstName + ' ' + LastName AS FullName,
    JobTitle,
    Salary,
    ISNULL(Bonus, 0) AS Bonus,
    Salary + ISNULL(Bonus, 0) AS TotalComp
FROM dbo.Employees
ORDER BY TotalComp DESC;`,
  },
  {
    id: 'basic-distinct-offset',
    category: 'Basics',
    title: 'DISTINCT & OFFSET / FETCH Pagination',
    difficulty: 'Beginner',
    database: 'PracticeDB',
    description: 'Paginate query results using SQL Server OFFSET ... ROWS FETCH NEXT ... ROWS ONLY.',
    sql: `-- Distinct countries
SELECT DISTINCT Country
FROM dbo.Customers
ORDER BY Country;

-- Pagination: Skip 5 rows, fetch next 5 rows
SELECT ProductID, SKU, ProductName, Category, UnitPrice
FROM dbo.Products
ORDER BY UnitPrice DESC
OFFSET 5 ROWS FETCH NEXT 5 ROWS ONLY;`,
  },
  {
    id: 'filter-like-between',
    category: 'Filtering',
    title: 'WHERE, LIKE, IN, BETWEEN & NULL',
    difficulty: 'Beginner',
    database: 'PracticeDB',
    description: 'Filter rows using multiple T-SQL predicates and NULL checks.',
    sql: `-- Employees without a bonus hired between 2020 and 2024
SELECT EmpID, FirstName, LastName, JobTitle, Salary, Bonus, HireDate
FROM dbo.Employees
WHERE Bonus IS NULL
  AND HireDate BETWEEN '2020-01-01' AND '2024-12-31'
  AND JobTitle LIKE '%Engineer%' OR JobTitle LIKE '%Accountant%' OR JobTitle LIKE '%Talent%';

-- Customers in selected countries
SELECT CustomerID, CompanyName, City, Country, Segment
FROM dbo.Customers
WHERE Country IN ('USA', 'India', 'Canada')
ORDER BY Country, CompanyName;`,
  },
  {
    id: 'filter-case-iif',
    category: 'Filtering',
    title: 'CASE WHEN & IIF Conditional Logic',
    difficulty: 'Beginner',
    database: 'PracticeDB',
    description: 'Classify salaries into tiers using CASE WHEN and inline IIF().',
    sql: `SELECT
    FirstName + ' ' + LastName AS EmployeeName,
    Salary,
    CASE
        WHEN Salary >= 150000 THEN 'Executive'
        WHEN Salary >= 110000 THEN 'Senior'
        WHEN Salary >= 85000 THEN 'Mid-Level'
        ELSE 'Junior'
    END AS SalaryBand,
    IIF(Bonus IS NOT NULL, 'Bonus Eligible', 'No Bonus') AS BonusStatus
FROM dbo.Employees
ORDER BY Salary DESC;`,
  },
  {
    id: 'joins-inner-left',
    category: 'Joins',
    title: 'INNER JOIN, LEFT JOIN & Multi-Table',
    difficulty: 'Beginner',
    database: 'PracticeDB',
    description: 'Combine Orders, Customers, and Employees using INNER and LEFT JOINs.',
    sql: `-- Multi-table INNER JOIN
SELECT
    o.OrderID,
    o.OrderDate,
    c.CompanyName,
    c.Country,
    e.FirstName + ' ' + e.LastName AS SalesRep,
    o.Status,
    o.TotalAmount
FROM dbo.Orders o
INNER JOIN dbo.Customers c ON o.CustomerID = c.CustomerID
INNER JOIN dbo.Employees e ON o.EmployeeID = e.EmpID
ORDER BY o.OrderDate DESC;

-- Self JOIN: Employee and their Manager
SELECT
    e.FirstName + ' ' + e.LastName AS Employee,
    e.JobTitle,
    ISNULL(m.FirstName + ' ' + m.LastName, 'CEO / Top Level') AS Manager
FROM dbo.Employees e
LEFT JOIN dbo.Employees m ON e.ManagerID = m.EmpID
ORDER BY Manager, Employee;`,
  },
  {
    id: 'agg-group-having',
    category: 'Aggregations',
    title: 'GROUP BY, HAVING & STRING_AGG',
    difficulty: 'Intermediate',
    database: 'PracticeDB',
    description: 'Summarize department headcount, salary metrics, and concatenate member names.',
    sql: `SELECT
    d.DeptName,
    COUNT(e.EmpID) AS Headcount,
    ROUND(SUM(e.Salary), 2) AS TotalPayroll,
    ROUND(AVG(e.Salary), 2) AS AvgSalary,
    MIN(e.Salary) AS MinSalary,
    MAX(e.Salary) AS MaxSalary,
    STRING_AGG(e.FirstName, ', ') AS TeamMembers
FROM dbo.Departments d
LEFT JOIN dbo.Employees e ON d.DeptID = e.DeptID
GROUP BY d.DeptName
HAVING COUNT(e.EmpID) >= 2
ORDER BY TotalPayroll DESC;`,
  },
  {
    id: 'cte-subquery',
    category: 'Subqueries & CTEs',
    title: 'Common Table Expression (WITH CTE)',
    difficulty: 'Intermediate',
    database: 'PracticeDB',
    description: 'Find employees earning above their own department average using a CTE.',
    sql: `WITH DeptAverages AS (
    SELECT
        DeptID,
        ROUND(AVG(Salary), 2) AS DeptAvgSalary
    FROM dbo.Employees
    GROUP BY DeptID
)
SELECT
    e.FirstName + ' ' + e.LastName AS Employee,
    d.DeptName,
    e.Salary,
    da.DeptAvgSalary,
    ROUND(e.Salary - da.DeptAvgSalary, 2) AS DiffFromAvg
FROM dbo.Employees e
INNER JOIN DeptAverages da ON e.DeptID = da.DeptID
INNER JOIN dbo.Departments d ON e.DeptID = d.DeptID
WHERE e.Salary > da.DeptAvgSalary
ORDER BY DiffFromAvg DESC;`,
  },
  {
    id: 'recursive-cte',
    category: 'Subqueries & CTEs',
    title: 'Recursive CTE (Org Hierarchy)',
    difficulty: 'Advanced',
    database: 'PracticeDB',
    description: 'Walk the employee-manager reporting hierarchy recursively.',
    sql: `WITH OrgChart AS (
    SELECT
        EmpID,
        FirstName + ' ' + LastName AS FullName,
        JobTitle,
        ManagerID,
        0 AS Level
    FROM dbo.Employees
    WHERE ManagerID IS NULL

    UNION ALL

    SELECT
        e.EmpID,
        e.FirstName + ' ' + e.LastName,
        e.JobTitle,
        e.ManagerID,
        oc.Level + 1
    FROM dbo.Employees e
    INNER JOIN OrgChart oc ON e.ManagerID = oc.EmpID
)
SELECT
    REPLICATE('    ', Level) + FullName AS Hierarchy,
    JobTitle,
    Level
FROM OrgChart
ORDER BY Level, FullName;`,
  },
  {
    id: 'window-ranking',
    category: 'Window Functions',
    title: 'ROW_NUMBER, RANK, DENSE_RANK & Running Total',
    difficulty: 'Intermediate',
    database: 'PracticeDB',
    description: 'Rank employees within each department and calculate cumulative order revenue.',
    sql: `-- Rank employees by salary within each department
SELECT
    d.DeptName,
    e.FirstName + ' ' + e.LastName AS Employee,
    e.Salary,
    ROW_NUMBER() OVER (PARTITION BY d.DeptName ORDER BY e.Salary DESC) AS RowNum,
    RANK() OVER (PARTITION BY d.DeptName ORDER BY e.Salary DESC) AS SalaryRank,
    DENSE_RANK() OVER (PARTITION BY d.DeptName ORDER BY e.Salary DESC) AS DenseSalaryRank
FROM dbo.Employees e
INNER JOIN dbo.Departments d ON e.DeptID = d.DeptID;

-- Monthly running total of orders with LAG()
SELECT
    OrderID,
    OrderDate,
    TotalAmount,
    LAG(TotalAmount, 1, 0) OVER (ORDER BY OrderDate, OrderID) AS PrevOrderAmount,
    SUM(TotalAmount) OVER (ORDER BY OrderDate, OrderID) AS RunningTotal
FROM dbo.Orders
ORDER BY OrderDate, OrderID;`,
  },
  {
    id: 'ddl-create-crud',
    category: 'DDL & DML',
    title: 'CREATE TABLE, INSERT, UPDATE & DELETE',
    difficulty: 'Beginner',
    database: 'PracticeDB',
    description: 'Create a brand-new table with IDENTITY, insert rows, update, select, and clean up.',
    sql: `-- Drop if re-running this practice script
DROP TABLE IF EXISTS dbo.Tasks;
GO

CREATE TABLE dbo.Tasks (
    TaskID INT IDENTITY(1,1) PRIMARY KEY,
    Title NVARCHAR(100) NOT NULL,
    Priority NVARCHAR(20) NOT NULL DEFAULT 'Medium',
    IsCompleted BIT NOT NULL DEFAULT 0,
    CreatedAt DATETIME NOT NULL DEFAULT GETDATE()
);

INSERT INTO dbo.Tasks (Title, Priority, IsCompleted) VALUES
    ('Learn SELECT and WHERE', 'High', 1),
    ('Practice INNER and LEFT JOINs', 'High', 0),
    ('Master GROUP BY and HAVING', 'Medium', 0),
    ('Write a Window Function query', 'Low', 0);

UPDATE dbo.Tasks
SET IsCompleted = 1
WHERE TaskID = 2;

SELECT * FROM dbo.Tasks;`,
  },
  {
    id: 'create-database-use',
    category: 'DDL & DML',
    title: 'CREATE DATABASE & USE',
    difficulty: 'Beginner',
    database: 'master',
    description: 'Create your own SQL Server database, switch context with USE, and build a table.',
    sql: `CREATE DATABASE LearningLab;
GO

USE LearningLab;
GO

DROP TABLE IF EXISTS dbo.Notes;

CREATE TABLE dbo.Notes (
    NoteID INT IDENTITY(1,1) PRIMARY KEY,
    Topic NVARCHAR(80) NOT NULL,
    Content NVARCHAR(500) NOT NULL,
    CreatedDate DATETIME NOT NULL DEFAULT GETDATE()
);

INSERT INTO dbo.Notes (Topic, Content) VALUES
    ('Joins', 'INNER JOIN returns matching rows; LEFT JOIN keeps all left rows.'),
    ('Indexing', 'Indexes speed up WHERE, JOIN, and ORDER BY lookups.');

SELECT * FROM dbo.Notes;`,
  },
  {
    id: 'tsql-vars-if-while',
    category: 'T-SQL Programming',
    title: 'DECLARE, SET, PRINT, IF & WHILE Loop',
    difficulty: 'Intermediate',
    database: 'PracticeDB',
    description: 'Use procedural T-SQL variables, conditionals, loops, and PRINT messages.',
    sql: `DECLARE @MinSalary DECIMAL(10,2) = 120000;
DECLARE @Count INT;

SELECT @Count = COUNT(*) FROM dbo.Employees WHERE Salary >= @MinSalary;

PRINT 'Employees earning at least $120,000: ' + CAST(@Count AS VARCHAR(10));

IF @Count > 5
BEGIN
    PRINT 'Result: More than 5 high earners found.';
END
ELSE
BEGIN
    PRINT 'Result: 5 or fewer high earners found.';
END;

DECLARE @i INT = 1;
DECLARE @Sum INT = 0;

WHILE @i <= 5
BEGIN
    SET @Sum = @Sum + @i;
    PRINT 'Step ' + CAST(@i AS VARCHAR(10)) + ' -> Running Sum = ' + CAST(@Sum AS VARCHAR(10));
    SET @i = @i + 1;
END;`,
  },
  {
    id: 'tsql-try-catch-tran',
    category: 'T-SQL Programming',
    title: 'Transactions & TRY...CATCH',
    difficulty: 'Advanced',
    database: 'PracticeDB',
    description: 'Wrap writes in BEGIN TRAN / COMMIT and catch errors gracefully.',
    sql: `BEGIN TRY
    BEGIN TRANSACTION;

    -- Intentionally trigger an error by querying a missing table
    SELECT * FROM dbo.NonExistentTable;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    PRINT 'Caught Error #' + CAST(ERROR_NUMBER() AS VARCHAR(10)) + ': ' + ERROR_MESSAGE();
END CATCH;`,
  },
  {
    id: 'date-string-functions',
    category: 'Functions',
    title: 'Date & String T-SQL Functions',
    difficulty: 'Beginner',
    database: 'PracticeDB',
    description: 'Test GETDATE, DATEADD, DATEDIFF, YEAR, LEN, LEFT, RIGHT, CHARINDEX, and FORMAT.',
    sql: `SELECT
    GETDATE() AS CurrentLocalDateTime,
    DATEADD(day, 30, GETDATE()) AS Plus30Days,
    DATEDIFF(day, '2025-01-01', '2025-12-31') AS DaysIn2025,
    DATENAME(month, '2025-07-04') AS MonthName,
    EOMONTH('2025-02-10') AS EndOfFeb2025,
    LEN('SQL Server 2022   ') AS LengthTrimmedEnd,
    LEFT('Microsoft SQL', 9) AS LeftPart,
    RIGHT('Microsoft SQL', 3) AS RightPart,
    CHARINDEX('SQL', 'Learn SQL Server') AS SqlPosition,
    REVERSE('SSMS 22') AS ReversedText,
    FORMAT(148500.5, 'C2') AS FormattedCurrency,
    NEWID() AS UniqueGuid;`,
  },
  {
    id: 'stored-procedures',
    category: 'Views & Procedures',
    title: 'Create & Execute Stored Procedures',
    difficulty: 'Intermediate',
    database: 'PracticeDB',
    description: 'Define a parameterized stored procedure and execute it with EXEC.',
    sql: `-- Execute pre-installed procedure
EXEC dbo.usp_GetEmployeesByDept @DeptName = 'Engineering';
GO

-- Create your own stored procedure
CREATE OR ALTER PROCEDURE dbo.usp_TopProductsByCategory
    @Category NVARCHAR(40)
AS
BEGIN
    SELECT TOP 5 ProductID, SKU, ProductName, UnitPrice, StockQty
    FROM dbo.Products
    WHERE Category = @Category
    ORDER BY UnitPrice DESC;
END;
GO

EXEC dbo.usp_TopProductsByCategory @Category = 'Hardware';`,
  },
  {
    id: 'system-metadata',
    category: 'System & Catalog',
    title: 'sp_databases, sp_tables, sp_help & @@VERSION',
    difficulty: 'Beginner',
    database: 'PracticeDB',
    description: 'Inspect SQL Server instance version, databases, tables, and column metadata.',
    sql: `SELECT @@VERSION AS ServerVersion, @@SERVERNAME AS ServerName, DB_NAME() AS CurrentDB;

EXEC sp_databases;

EXEC sp_tables;

EXEC sp_help 'Employees';

SELECT * FROM INFORMATION_SCHEMA.TABLES;`,
  },
  {
    id: 'university-analytics',
    category: 'UniversityDB Practice',
    title: 'Student Transcript & GPA Analysis',
    difficulty: 'Intermediate',
    database: 'UniversityDB',
    description: 'Query the UniversityDB database to analyze course scores and top students.',
    sql: `USE UniversityDB;
GO

SELECT
    c.CourseCode,
    c.Title AS CourseTitle,
    i.FullName AS Instructor,
    COUNT(e.EnrollmentID) AS StudentsEnrolled,
    ROUND(AVG(e.Score), 2) AS AvgScore,
    MAX(e.Score) AS HighestScore
FROM dbo.Courses c
INNER JOIN dbo.Instructors i ON c.InstructorID = i.InstructorID
LEFT JOIN dbo.Enrollments e ON c.CourseID = e.CourseID
GROUP BY c.CourseCode, c.Title, i.FullName
ORDER BY AvgScore DESC;`,
  },
];

export const QUERY_LIBRARY_CATEGORIES = [
  'All',
  ...Array.from(new Set(QUERY_LIBRARY.map((q) => q.category))),
];
