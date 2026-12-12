# Ascent 2026 · Round 3 syllabus (draft)

Status: draft for review. Nothing here is published yet.

Round 3 is the onsite final on 20 December 2026, announced as "Language and tools":
language mastery, build systems, profiling and debugging.

The Round 3 syllabus has three parts:

- **Part A:** everything from Rounds 1 and 2, merged into one list.
- **Part B:** the tools the round was announced with.
- **Part C:** a short set of minor C++ additions.

Topics marked * are stretch material: useful to know, and not needed for full marks.

---

## Part A · Consolidated Rounds 1 and 2 (topics 1 to 47)

Round 2's 47 topics already cover almost all of Round 1. The spine below is Round 2's
seven levels. Round 1 items that Round 2 did not name are added to the right topic and
marked **(R1)**.

### Level 1 · Language basics

| # | Topic | Scope |
|---|---|---|
| 1 | Types and declarations | fundamental types, `<cstdint>`, integer promotion and conversion, narrowing, signed and unsigned, signed overflow, `auto`, `decltype`, aggregate, designated and list initialisation, the most vexing parse, `enum` / `enum class`, `using` aliases, `typedef`; **(R1)** keywords and identifiers, literals (integer suffixes, character and string literals, raw strings), operators and precedence, control flow (`if` / `switch` with initialiser, fallthrough, range-for), C-style arrays and array-to-pointer decay |
| 2 | const and cv-qualifiers | `const`, `mutable`, const member functions and overloads, pointer-to-const, const pointer, top-level and low-level const, `volatile` |
| 3 | Functions and name lookup | overload resolution, default arguments, ADL, namespaces, using declarations and directives, name hiding, `explicit`, converting constructors, deleted functions, trailing return types |
| 4 | Classes and special members | constructors, destructors, member initialiser lists, initialisation order, rules of zero, three and five, copy operations, defaulted and deleted members, static members, nested types, friends |
| 5 | Inheritance and polymorphism | virtual functions and destructors, `override`, `final`, abstract classes, slicing, vtables, multiple and virtual inheritance, the diamond problem, inheritance access |
| 6 | Casts and RTTI | `static_cast`, `dynamic_cast`, `const_cast`, `reinterpret_cast`, `std::bit_cast`, C-style casts, `typeid`, `std::type_info` |

### Level 2 · Objects and lifetime

| # | Topic | Scope |
|---|---|---|
| 7 | Lifetime and storage | automatic, static, thread and dynamic storage, stack and heap, static initialisation order, `constinit`, temporaries, lifetime extension, dangling |
| 8 | Move semantics | value categories, move operations, `std::move`, `std::forward`, forwarding references, reference collapsing, copy elision, RVO, NRVO, moved-from state |
| 9 | Ownership | `unique_ptr`, `shared_ptr`, `weak_ptr`, `make_unique`, `make_shared`, custom deleters, control block layout, reference cycles, non-owning raw pointers, `enable_shared_from_this` * |
| 10 | RAII and exception safety | RAII, scope guards, the three guarantees, copy-and-swap, ADL swap, `noexcept`, stack unwinding, throwing destructors, exception cost |
| 11 | Error handling | `std::optional`, `std::expected` and its monadic operations, error enums, `std::error_code`, exceptions against return values, total and partial functions, `std::unreachable`; **(R1)** `std::exception` hierarchy |
| 12 | Operators and comparison | operator overloading, `operator<=>`, the three orderings, defaulted comparisons, `std::cmp_less` and family, `std::in_range`, strict weak ordering |
| 13 | Utility types | `pair`, `tuple`, `tie`, `apply`, structured bindings, `variant`, `visit`, `any`, `reference_wrapper`, `to_underlying`, `std::byte` |
| 14 | Lambdas and callables | closures, captures, init-captures, mutable, generic and template lambdas, `std::function`, `std::move_only_function`, `std::invoke`, `bind_front`, `bind_back`, projections |
| 15 | Separate compilation | headers, include guards, `#pragma once`, forward declarations, include weight, the preprocessor, macros, header compile cost |

### Level 3 · Standard library

| # | Topic | Scope |
|---|---|---|
| 16 | Containers | all sequence, ordered and unordered containers, complexity guarantees, iterator invalidation, `insert` / `emplace` / `try_emplace`, node handles |
| 17 | Container internals | vector growth, `reserve`, `shrink_to_fit`, SSO, red-black trees, buckets, load factor, rehashing, `std::hash`, custom hashes, deque blocks; **(R1)** `std::array` internals |
| 18 | Iterators | the categories, `iterator_traits`, sentinels, `advance`, `distance`, insert, stream and reverse iterators, writing an iterator |
| 19 | Algorithms | sorting, partitioning, selection, set operations, predicates, `transform`, `accumulate`, the erase-remove idiom |
| 20 | Searching and ordering | `lower_bound`, `upper_bound`, `equal_range`, `binary_search`, hand-written binary search, comparators and consistency, counting and radix sort, stability |
| 21 | Strings and views | `string`, `string_view`, `span`, `starts_with` / `ends_with` / `contains`, dangling views, encoding, `char8_t` *, locales, `std::regex` |
| 22 | Parsing and formatting | `<charconv>`, `std::format`, `formatter` specialisation, `stod` / `stoi`, string streams, `std::endl` against `'\n'`, `sync_with_stdio`, buffered and unbuffered I/O |
| 23 | Numerics library | reductions and scans, `gcd`, `lcm`, `midpoint`, `<cmath>`, `fma`, `hypot`, `<random>`, `<chrono>` |
| 24 | Ranges and views | the standard views through C++23, `ranges::to`, `fold_left`, range algorithms, laziness, borrowed and dangling ranges |

### Level 4 · Templates and compile time

| # | Topic | Scope |
|---|---|---|
| 25 | Templates | function, class and member templates, type and non-type parameters, variadic packs, fold expressions, specialisation, CTAD, two-phase lookup, dependent names; **(R1)** worked project: a generic `Matrix<T, R, C>` |
| 26 | Deduction and traits | deduction, `decltype(auto)`, `declval`, `<type_traits>`, `void_t`, SFINAE, `enable_if`, tag dispatch, detection idioms |
| 27 | Concepts | `concept`, `requires` clauses and expressions, standard concepts, subsumption, constraints against SFINAE |
| 28 | Compile-time computation | `constexpr`, `consteval`, `if constexpr`, `static_assert`, constant evaluation rules, constexpr containers, lookup tables, compile-time strings *, CRTP *, policy-based design *, type lists * |

### Level 5 · Performance and hardware

| # | Topic | Scope |
|---|---|---|
| 29 | Data layout | layout, alignment, padding, `alignof`, `alignas`, `offsetof`, AoS against SoA, EBO, `[[no_unique_address]]` * |
| 30 | Memory hierarchy | cache lines, L1 to L3, locality, pointer chasing, bandwidth, prefetching, TLB *, false sharing (moves to topic 53 in Round 3) |
| 31 | Allocation | cost of `new`, growth policies, amortised analysis, buffer reuse, arenas, pools, `std::pmr`, custom allocators * |
| 32 | Dispatch and indirection | branch prediction and misprediction, branchless code, `[[likely]]`, virtual dispatch cost, devirtualisation, type erasure cost, inlining |
| 33 | Floating point | IEEE 754, epsilon, non-associativity, cancellation, tolerances, NaN, infinity, signed zero, `nextafter`, compensated summation * |
| 34 | Bit manipulation | `<bit>` functions, `byteswap`, `endian`, masks, shifts, packing |
| 35 | The optimiser | `-O` levels, the standard optimisation passes, auto-vectorisation and its barriers, aliasing, `-ffast-math`, reading generated assembly (now core; see topic 52) |
| 36 | Benchmarking | wall and CPU time, clocks, median, variance, noise, warm and cold cache, DCE in benchmarks, flame graphs, Amdahl's law |

### Level 6 · Advanced

| # | Topic | Scope |
|---|---|---|
| 37 | Linkage and the ODR | declarations and definitions, the ODR, internal and external linkage, inline variables, `extern "C"`, name mangling, linker against compiler errors, ABI stability |
| 38 | Interface design | pimpl, `unique_ptr<Impl>`, `shared_ptr<const T>`, value against reference semantics, pre- and postconditions, invariants |
| 39 | Writing data structures | flat sorted vectors, open addressing, probing, chaining, tombstones, intrusive containers, ring buffers, free lists, SBO, heaps, indexed heaps |
| 40 | Undefined behaviour | UB, unspecified, implementation-defined and erroneous behaviour, the common UB classes, sequencing, `std::launder` * |
| 41 | Determinism | bit-identical output, iteration and hash order, platform and compiler differences, tolerance-based reference answers |

### Level 7 · External libraries

| # | Topic | Scope |
|---|---|---|
| 42 | nlohmann/json | parse, access, type checks, `get<T>`, `dump`, `ordered_json`, SAX |
| 43 | Boost.Unordered | flat and node maps and sets, load factor, custom hash, heterogeneous lookup |
| 44 | Boost.Container | `small_vector`, `static_vector`, `flat_map`, `flat_set`, `stable_vector`, `devector` * |
| 45 | Boost.Math | constants, special functions, interpolators, root finding, quadrature |
| 46 | Boost.Multiprecision | `cpp_int`, 128-bit ints, rationals, binary and decimal floats |
| 47 | Boost.Graph | graph types, descriptors, property maps, traversals, shortest paths, components, MST |

---

## Part B · Tools, the announced focus (topics 48 to 52)

These were explicitly out of scope in Round 2 ("CMake, build systems, gdb, perf"). They
are what the Round 3 announcement already promises.

| # | Topic | Scope |
|---|---|---|
| 48 | Compiling and linking | translation units to object files to the linker, `-std=c++23`, `-Wall -Wextra -Wpedantic -Werror`, `-g` with `-O2`, static and shared libraries, link order, reading "undefined reference" errors, `nm`, `c++filt`, `ldd` |
| 49 | CMake | `add_executable`, `add_library`, `target_link_libraries`, `target_include_directories`, PRIVATE / PUBLIC / INTERFACE, `target_compile_features`, build types (Debug, Release, RelWithDebInfo), out-of-source builds, the Ninja generator, `compile_commands.json`, `find_package`, `FetchContent` * |
| 50 | Debuggers | gdb or lldb: breakpoints (conditional and temporary), watchpoints, `run`, `next`, `step`, `finish`, `bt`, `frame`, `print`, `display`, `info locals`, core dumps, attaching to a process, `<optimized out>` |
| 51 | Sanitizers and checkers | AddressSanitizer, UndefinedBehaviorSanitizer, ThreadSanitizer, LeakSanitizer, `-fno-omit-frame-pointer`, reading a sanitizer report, `_GLIBCXX_ASSERTIONS`, Valgrind memcheck, clang-tidy * |
| 52 | Profiling | `perf stat`, `perf record`, `perf report`, call graphs, flame graphs, hardware counters (cycles, instructions, IPC, cache misses, branch misses), sampling against instrumentation, reading assembly in `perf annotate` or Compiler Explorer, callgrind *, PGO * |

---

## Part C · Minor C++ additions (topics 53 to 57)

The brief asked for "a few minor things". Each one below is small, ties into material
participants already studied, and supports the tools focus. Nothing here needs a new
mental model on eight days' notice.

| # | Topic | Scope | Why this one |
|---|---|---|---|
| 53 | Concurrency essentials | `std::thread`, `std::jthread`, join and detach, `std::mutex`, `lock_guard`, `scoped_lock`, `unique_lock`, `std::atomic` load / store / `fetch_add`, data races are UB, the default `seq_cst` ordering, false sharing, `hardware_destructive_interference_size`; `condition_variable` *, `memory_order_relaxed` * | Round 1 already listed atomics and false sharing as stretch. ThreadSanitizer (topic 51) needs a race to find. This stays at the "spot and fix the race" level: no lock-free design. |
| 54 | Diagnostics in code | `assert` and `NDEBUG`, `static_assert` messages, `[[nodiscard]]`, `[[maybe_unused]]`, `[[deprecated]]`, `[[fallthrough]]`, `std::source_location`, `std::stacktrace` * | The language side of debugging. Pairs with topics 50 and 51. |
| 55 | C++23 library additions | `std::print`, `std::println`, `std::mdspan`, `std::flat_map`, `std::flat_set` | `mdspan` is the standard answer to the Round 1 Matrix project; `flat_map` is the standard version of Boost.Container's (topic 44). |
| 56 | C++23 language additions | deducing `this` (explicit object parameter), multidimensional `operator[]`, `if consteval`, `auto(x)` decay-copy, the `uz` literal suffix, `[[assume]]` * | Each is a one-line feature that extends topics 4, 25, 28 or 35. |
| 57 | Configuration and build-facing C++ | feature-test macros and `<version>`, `__has_include`, conditional compilation, `extern template` and explicit instantiation, LTO and the ODR violations it exposes, inline namespaces * | The C++ that a build system controls. Bridges topics 37 and 49. |

## Still out of scope in Round 3

| Category | Details |
|---|---|
| Concurrency (advanced) | lock-free data structures, acquire / release reasoning, `std::async`, executors, coroutines |
| Language | modules, C++26 features (contracts, reflection) |
| Low level | intrinsics, inline assembly |
| Domains | networking, GUI, databases |

## Decisions needed before publishing

1. **Toolchain on the onsite machines.** `std::print` needs GCC 14+ or Clang 18+ with libc++.
   `std::flat_map` and `std::flat_set` need GCC 15+ or libc++ 20+. `std::stacktrace` needs
   `-lstdc++exp` on GCC. If the machines run GCC 13 or 14, drop `flat_map` / `flat_set` from
   topic 55 or mark them stretch.
2. **Debugger and profiler choice.** Name one debugger (gdb or lldb) and confirm `perf` works on
   the onsite machines. `perf` inside VMs or containers often lacks hardware counters.
3. **Round 2 inconsistency to fix.** Round 2 lists `-ffast-math` in topic 35 and also in its
   out-of-scope list. The consolidated list keeps it in topic 35 and drops it from out of scope.
4. **Concurrency depth.** Topic 53 is the largest addition. If it feels like too much for eight
   days, mark everything in it stretch except data races, `std::mutex`, `scoped_lock` and
   `std::atomic`.
